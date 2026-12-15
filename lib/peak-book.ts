/**
 * Gipfelbuch: Besteigungen je Gipfel gruppieren, sortieren, filtern (rein, ohne DB).
 * Eingabe sind Zeilen aus `tour_peaks` gemachter Touren des Nutzers (siehe `lib/db/repos/peak-book.ts`).
 */
import type { PeakRouteRole } from "./types";

export interface PeakBookRow {
  tourId: string;
  tourTitle: string;
  /** `YYYY-MM-DD` oder null. */
  date: string | null;
  osmId: number | null;
  name: string;
  ele: number | null;
  routeText: string | null;
  role: PeakRouteRole | null;
}

export interface PeakAscent {
  tourId: string;
  tourTitle: string;
  date: string | null;
  routes: string[];
}

export interface PeakBookEntry {
  key: string;
  osmId: number | null;
  name: string;
  ele: number | null;
  /** Anzahl Touren, auf denen der Gipfel bestiegen wurde. */
  ascents: number;
  /** Eindeutige Routen (Reihenfolge des ersten Auftretens, aelteste Besteigung zuerst). */
  routes: string[];
  firstDate: string | null;
  lastDate: string | null;
  /** Neueste zuerst. */
  tours: PeakAscent[];
}

const fold = (s: string) =>
  s
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/ß/g, "ss")
    .replace(/\s+/g, " ")
    .trim();

/** Gleicher Gipfel = gleiche OSM-ID, sonst gleicher (normalisierter) Name. */
export function peakKey(row: Pick<PeakBookRow, "osmId" | "name">): string {
  return row.osmId != null ? `osm:${row.osmId}` : `name:${fold(row.name)}`;
}

export function groupPeakBook(rows: readonly PeakBookRow[]): PeakBookEntry[] {
  const byKey = new Map<string, PeakBookRow[]>();
  for (const r of rows) {
    if (!r.name.trim()) continue;
    const k = peakKey(r);
    byKey.set(k, [...(byKey.get(k) ?? []), r]);
  }
  const entries: PeakBookEntry[] = [];
  for (const [key, group] of byKey) {
    // je Tour zusammenfassen (Auf- und Abstieg derselben Tour = eine Besteigung)
    const perTour = new Map<string, PeakAscent>();
    for (const r of group) {
      const a = perTour.get(r.tourId) ?? { tourId: r.tourId, tourTitle: r.tourTitle, date: r.date, routes: [] };
      const route = r.routeText?.trim();
      if (route && !a.routes.includes(route)) a.routes.push(route);
      perTour.set(r.tourId, a);
    }
    const tours = [...perTour.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
    const chronological = [...tours].reverse();
    const routes: string[] = [];
    for (const t of chronological) for (const r of t.routes) if (!routes.includes(r)) routes.push(r);
    const dates = tours.map((t) => t.date).filter((d): d is string => d != null).sort();
    const named = group.find((r) => r.name.trim())!;
    entries.push({
      key,
      osmId: named.osmId,
      name: named.name.trim(),
      ele: group.reduce<number | null>((m, r) => (r.ele != null && (m == null || r.ele > m) ? r.ele : m), null),
      ascents: tours.length,
      routes,
      firstDate: dates[0] ?? null,
      lastDate: dates[dates.length - 1] ?? null,
      tours,
    });
  }
  return entries;
}

export const PEAK_SORTS = ["ele", "count", "last", "first", "name"] as const;
export type PeakSort = (typeof PEAK_SORTS)[number];

export const PEAK_SORT_LABELS: Record<PeakSort, string> = {
  ele: "Höhe",
  count: "Anzahl Besteigungen",
  last: "Letzte Besteigung",
  first: "Erste Besteigung",
  name: "Name",
};

export function parsePeakSort(v: string | undefined): PeakSort {
  return (PEAK_SORTS as readonly string[]).includes(v ?? "") ? (v as PeakSort) : "ele";
}

export function sortPeakBook(entries: readonly PeakBookEntry[], sort: PeakSort): PeakBookEntry[] {
  const byName = (a: PeakBookEntry, b: PeakBookEntry) => a.name.localeCompare(b.name, "de");
  const cmp: Record<PeakSort, (a: PeakBookEntry, b: PeakBookEntry) => number> = {
    ele: (a, b) => (b.ele ?? -1) - (a.ele ?? -1) || byName(a, b),
    count: (a, b) => b.ascents - a.ascents || (b.ele ?? -1) - (a.ele ?? -1) || byName(a, b),
    last: (a, b) => (b.lastDate ?? "").localeCompare(a.lastDate ?? "") || byName(a, b),
    first: (a, b) => (b.firstDate ?? "").localeCompare(a.firstDate ?? "") || byName(a, b),
    name: byName,
  };
  return [...entries].sort(cmp[sort]);
}

/** Suche in Gipfel- und Routennamen (ohne Beachtung von Gross-/Kleinschreibung und Umlauten). */
export function filterPeakBook(entries: readonly PeakBookEntry[], query: string): PeakBookEntry[] {
  const q = fold(query);
  if (!q) return [...entries];
  return entries.filter((e) => fold(e.name).includes(q) || e.routes.some((r) => fold(r).includes(q)));
}

/** "Großglockner (3798 m) – 2× bestiegen: Stüdlgrat, Normalweg" */
export function formatPeakLine(e: Pick<PeakBookEntry, "name" | "ele" | "ascents" | "routes">): string {
  const ele = e.ele != null ? ` (${e.ele} m)` : "";
  const routes = e.routes.length ? `: ${e.routes.join(", ")}` : "";
  return `${e.name}${ele} – ${e.ascents}× bestiegen${routes}`;
}
