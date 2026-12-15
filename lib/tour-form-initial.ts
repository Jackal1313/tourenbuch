import "server-only";
import type { TourFormInitial } from "@/components/tours/form-types";
import { berlinTime, formatDuration, todayBerlin } from "./dates";
import { listTourCompanions } from "./db/repos/companions";
import { getRoutes } from "./db/repos/routes";
import { listTourHutDrafts } from "./db/repos/tour-huts";
import type { TourDetail } from "./db/repos/tours";

/** Leeres Formular; Idee: ohne Datum, Gemacht: Datum heute. */
export function emptyTourFormInitial(status: TourFormInitial["status"] = "done"): TourFormInitial {
  return {
    id: null,
    title: "",
    status,
    aborted: false,
    date: status === "done" ? todayBerlin() : "",
    endDate: "",
    startTime: "",
    type: "mountain_hike",
    distanceKm: "",
    ascentM: "",
    descentM: "",
    duration: "",
    maxAltM: "",
    notes: "",
    rating: null,
    visibility: "private",
    difficulties: [],
    peaks: [],
    huts: [],
    companions: [],
    hasTrack: false,
    source: "manual",
  };
}

const km = (m: number | null) => (m == null ? "" : String(Math.round(m / 10) / 100).replace(".", ","));
const num = (n: number | null) => (n == null ? "" : String(n));

/** DB-Zeilen einer Tour -> Startwerte des Formulars (Gipfel mit gleicher `sortOrder` bilden einen Eintrag). */
export async function tourToFormInitial(d: TourDetail): Promise<TourFormInitial> {
  const t = d.tour;
  const routeRows = await getRoutes([...new Set(d.peaks.map((p) => p.routeId).filter((x): x is string => Boolean(x)))]);
  const routeById = new Map(routeRows.map((r) => [r.id, r]));
  const peaks: TourFormInitial["peaks"] = [];
  const bySort = new Map<number, (typeof d.peaks)[number][]>();
  for (const p of d.peaks) bySort.set(p.sortOrder, [...(bySort.get(p.sortOrder) ?? []), p]);
  for (const [, rows] of [...bySort].sort((a, b) => a[0] - b[0])) {
    const first = rows[0]!;
    const draft = (r: (typeof rows)[number] | undefined) => {
      if (!r?.routeText) return null;
      const cat = r.routeId ? routeById.get(r.routeId) : undefined;
      return { routeId: r.routeId, name: r.routeText, scale: cat?.defaultScale ?? null, grade: cat?.defaultGrade ?? null };
    };
    const up = rows.find((r) => r.role === "up" || r.role === null);
    const down = rows.find((r) => r.role === "down");
    peaks.push({
      osmId: first.osmId,
      name: first.name,
      ele: first.ele,
      up: draft(up),
      down: draft(down),
      showDown: Boolean(down),
    });
  }
  const hutRows = await listTourHutDrafts(t.ownerId, t.id);
  const companions = await listTourCompanions(t.ownerId, t.id);
  return {
    id: t.id,
    title: t.title,
    status: t.status,
    aborted: t.aborted,
    date: t.date ?? "",
    endDate: t.endDate ?? "",
    startTime: t.startedAt ? berlinTime(t.startedAt) : "",
    type: t.type,
    distanceKm: km(t.distanceM),
    ascentM: num(t.ascentM),
    descentM: num(t.descentM),
    duration: t.durationS == null ? "" : formatDuration(t.durationS),
    maxAltM: num(t.maxAltM),
    notes: t.notes ?? "",
    rating: t.rating,
    visibility: t.visibility,
    difficulties: d.difficulties,
    peaks,
    huts: hutRows.map((h) => ({
      ref: h.hutRef,
      name: h.name,
      ele: h.ele,
      kind: h.kind,
      // Besuchstag gleich Tourdatum: weiter dem Tourdatum folgen lassen
      date: h.date && h.date !== t.date ? h.date : "",
      nights: h.nights,
      createVisit: h.createVisit,
    })),
    companions: companions.map((c) => ({ userId: c.userId, name: c.name })),
    hasTrack: Boolean(t.gpxKey || t.track),
    source: t.source,
  };
}
