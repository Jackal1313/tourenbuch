/**
 * Registry der URL-Importer. Anleitung: `lib/importers/README.md`.
 *
 * Einen Importer anlegen = in `lib/importers/<site>.ts` exportieren, hier die Import-Zeile und den Eintrag in
 * `IMPORTERS` ergaenzen (alphabetisch).
 * Reihenfolge = Prioritaet; `opengraph` (Rueckfall fuer jede URL) bleibt als Letzter stehen.
 */
import { isValidGrade } from "../difficulty";
import type { ImportedTour, Importer } from "../types";
import { TOUR_TYPES } from "../types";
import { ImportError, type ImportErrorCode } from "./errors";
import { safeFetchFn } from "./http";
import { isIsoDate } from "../dates";

// --- Site-Importer (alphabetisch, eine Zeile je Importer) ---
import { alpenvereinaktiv } from "./alpenvereinaktiv";
import { bergfex } from "./bergfex";
import { bergsteigen } from "./bergsteigen";
import { bergtourOnline } from "./bergtour-online";
import { hikr } from "./hikr";
import { hoehenrausch } from "./hoehenrausch";
import { komoot } from "./komoot";
import { outdooractive } from "./outdooractive";
import { tourentipp } from "./tourentipp";
import { opengraph } from "./opengraph";

export const IMPORTERS: readonly Importer[] = [
  alpenvereinaktiv,
  bergfex,
  bergsteigen,
  bergtourOnline,
  hikr,
  hoehenrausch,
  komoot,
  outdooractive,
  tourentipp,
  // Rueckfall fuer jede URL: immer zuletzt
  opengraph,
];

/** Kennung fuer die Parser-Ueberwachung: Site-Importer unter ihrer Id, alles andere als `other`. */
export function importerSite(importerId: string | undefined): string {
  return !importerId || importerId === "opengraph" ? "other" : importerId;
}

/** Unterstuetzte Seiten fuer die Anzeige (ohne den allgemeinen OpenGraph-Rueckfall). */
export function supportedSites(importers: readonly Importer[] = IMPORTERS): { id: string; label: string }[] {
  return importers.filter((i) => i.id !== "opengraph").map((i) => ({ id: i.id, label: i.label }));
}

export { ImportError } from "./errors";
export type { ImportErrorCode } from "./errors";

export function toUrl(raw: string | URL): URL {
  if (raw instanceof URL) return raw;
  const trimmed = raw.trim();
  if (!trimmed) throw new ImportError("invalid_url", "Bitte eine Internetadresse eingeben.");
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    const url = new URL(withScheme);
    if (url.protocol !== "http:" && url.protocol !== "https:") throw new Error("scheme");
    return url;
  } catch {
    throw new ImportError("invalid_url", "Das ist keine gültige Internetadresse (http:// oder https://).");
  }
}

/** Erster passender Importer (Reihenfolge von `IMPORTERS`). */
export function findImporter(url: URL | string, importers: readonly Importer[] = IMPORTERS): Importer | undefined {
  const u = typeof url === "string" ? toUrl(url) : url;
  return importers.find((i) => i.canHandle(u));
}

export interface ImportOptions {
  /** Standard: `safeFetchFn` (SSRF-Schutz). In Tests eine Fake-Funktion. */
  fetchFn?: typeof fetch;
  /** Standard: `IMPORTERS`. */
  importers?: readonly Importer[];
}

export interface ImportResult {
  importerId: string;
  importerLabel: string;
  tour: ImportedTour;
  /** Hinweise fuer den Nutzer, z. B. wenn auf den allgemeinen Importer zurueckgefallen wurde. */
  warnings: string[];
  /** Gesetzt, wenn ein zustaendiger Site-Importer scheiterte und auf OpenGraph zurueckgefallen wurde. */
  fallbackFrom?: { importerId: string; code: ImportErrorCode };
}

/** Entfernt Unbrauchbares (ungueltige Grade, Datumswerte, negative Zahlen), damit das Formular nie davon abstuerzt. */
export function sanitizeImportedTour(t: ImportedTour, sourceUrl: string): ImportedTour {
  const num = (n: number | undefined, max: number) => (typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n) : undefined);
  const out: ImportedTour = {
    title: (t.title ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
    sourceUrl: t.sourceUrl || sourceUrl,
  };
  if (!out.title) throw new ImportError("parse_failed", "Auf der Seite wurde kein Titel gefunden.");
  if (t.date && isIsoDate(t.date)) out.date = t.date;
  if (t.endDate && isIsoDate(t.endDate) && out.date && t.endDate > out.date) out.endDate = t.endDate;
  if (t.type && (TOUR_TYPES as readonly string[]).includes(t.type)) out.type = t.type;
  const dist = num(t.distanceM, 3_000_000);
  if (dist !== undefined) out.distanceM = dist;
  const asc = num(t.ascentM, 30_000);
  if (asc !== undefined) out.ascentM = asc;
  const desc = num(t.descentM, 30_000);
  if (desc !== undefined) out.descentM = desc;
  const dur = num(t.durationS, 30 * 86400);
  if (dur !== undefined) out.durationS = dur;
  const maxAlt = num(t.maxAltM, 9000);
  if (maxAlt !== undefined) out.maxAltM = maxAlt;
  const peaks = (t.peaks ?? []).map((p) => ({ name: p.name?.trim(), route: p.route?.trim() || undefined })).filter((p): p is { name: string; route: string | undefined } => Boolean(p.name));
  if (peaks.length) out.peaks = peaks.slice(0, 30).map((p) => (p.route ? { name: p.name, route: p.route } : { name: p.name }));
  const diff = (t.difficulty ?? []).filter((d) => isValidGrade(d.scale, d.grade));
  if (diff.length) out.difficulty = diff;
  const huts = (t.huts ?? []).map((h) => h.name?.trim()).filter(Boolean).slice(0, 30).map((name) => ({ name }));
  if (huts.length) out.huts = huts;
  if (t.gpx && t.gpx.trim()) out.gpx = t.gpx;
  if (t.imageUrl) out.imageUrl = t.imageUrl;
  if (t.description?.trim()) out.description = t.description.trim().slice(0, 20_000);
  if (t.notes?.trim()) out.notes = t.notes.trim().slice(0, 20_000);
  if (t.startPoint && Number.isFinite(t.startPoint.lat) && Number.isFinite(t.startPoint.lon)) out.startPoint = t.startPoint;
  return out;
}

/**
 * URL eingeben -> passenden Importer waehlen -> `ImportedTour`. Schlaegt ein Site-Importer mit
 * `parse_failed` oder `unsupported` fehl, wird mit dem OpenGraph-Importer wiederholt (+ Warnung).
 * Wirft `ImportError` mit deutscher Meldung.
 */
export async function importFromUrl(rawUrl: string | URL, opts: ImportOptions = {}): Promise<ImportResult> {
  const url = toUrl(rawUrl);
  const importers = opts.importers ?? IMPORTERS;
  const fetchFn = opts.fetchFn ?? safeFetchFn;
  const importer = findImporter(url, importers);
  if (!importer) throw new ImportError("unsupported", "Für diese Adresse gibt es keinen Importer.");
  const warnings: string[] = [];
  const run = async (imp: Importer) => {
    try {
      return await imp.parse(url, fetchFn);
    } catch (e) {
      if (e instanceof ImportError) throw e;
      throw new ImportError("parse_failed", "Die Seite konnte nicht ausgewertet werden.", { cause: e });
    }
  };
  let used = importer;
  let fallbackFrom: ImportResult["fallbackFrom"];
  let tour: ImportedTour;
  try {
    tour = await run(importer);
  } catch (e) {
    const fallback = importers.find((i) => i.id === "opengraph");
    if (e instanceof ImportError && (e.code === "parse_failed" || e.code === "unsupported") && fallback && fallback !== importer) {
      warnings.push(`${importer.label}: ${e.message} Es wurden nur die allgemeinen Seitendaten übernommen.`);
      used = fallback;
      fallbackFrom = { importerId: importer.id, code: e.code };
      tour = await run(fallback);
    } else {
      throw e;
    }
  }
  return { importerId: used.id, importerLabel: used.label, tour: sanitizeImportedTour(tour, url.href), warnings, ...(fallbackFrom ? { fallbackFrom } : {}) };
}
