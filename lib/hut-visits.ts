/**
 * Huettenbesuche: Eingabe-Validierung (zod), Normalisierung und Huettenbuch-Statistik.
 * Rein, client- und serverseitig nutzbar. Datenzugriff: `lib/db/repos/huts.ts`.
 */
import { rawInputError } from "./de-date-input";
import { z } from "zod";
import { isIsoDate } from "./dates";
import { suggestSeason } from "./hut-utils";
import { HUT_STAY_KINDS, SEASONS, isHutRef, type HutRef, type HutStayKind, type Season } from "./types";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

const optInt = (min: number, max: number) =>
  z.preprocess((v) => {
    v = blank(v);
    return typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
  }, z.number({ error: "Bitte eine Zahl eingeben." }).int("Bitte eine ganze Zahl eingeben.").min(min).max(max).optional());

export const MAX_NIGHTS = 60;

export const visitFormSchema = z.object({
  hutRef: z.string().refine(isHutRef, "Ungültige Hütte."),
  date: z.preprocess(blank, z.string().refine(isIsoDate, "Ungültiges Datum.").optional()),
  kind: z.enum(HUT_STAY_KINDS),
  nights: optInt(0, MAX_NIGHTS),
  season: z.preprocess(blank, z.enum(SEASONS).optional()),
  winterraum: z.preprocess((v) => v === "on" || v === "true" || v === true, z.boolean()),
  tourId: z.preprocess(blank, z.uuid().optional()),
  rating: optInt(1, 5),
  notes: z.preprocess(blank, z.string().trim().max(4000).optional()),
});

export type VisitFormValues = z.infer<typeof visitFormSchema>;

/** Wie gespeichert: Einkehr = 0 Naechte, Uebernachtung mindestens 1; Saison aus dem Datum, wenn nicht gewaehlt. */
export interface VisitInput {
  hutRef: HutRef;
  date: string | null;
  kind: HutStayKind;
  nights: number;
  season: Season | null;
  winterraum: boolean;
  tourId: string | null;
  rating: number | null;
  notes: string | null;
}

export function normalizeVisit(v: VisitFormValues, tourType?: string | null): VisitInput {
  const nights = v.kind === "stop" ? 0 : Math.max(1, v.nights ?? 1);
  return {
    hutRef: v.hutRef as HutRef,
    date: v.date ?? null,
    kind: v.kind,
    nights,
    season: v.season ?? suggestSeason(v.date, tourType),
    winterraum: v.winterraum && v.kind === "overnight",
    tourId: v.tourId ?? null,
    rating: v.rating ?? null,
    notes: v.notes ?? null,
  };
}

export type VisitParse = { ok: true; input: VisitInput } | { ok: false; message: string };

export function parseVisitFormData(formData: FormData): VisitParse {
  const dateError = rawInputError(formData, "date", "date");
  if (dateError) return { ok: false, message: dateError };
  const raw: Record<string, unknown> = {};
  for (const k of ["hutRef", "date", "kind", "nights", "season", "winterraum", "tourId", "rating", "notes"]) {
    const v = formData.get(k);
    if (typeof v === "string") raw[k] = v;
  }
  const parsed = visitFormSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen." };
  return { ok: true, input: normalizeVisit(parsed.data) };
}

// ---------------------------------------------------------------------------
// Huettenbuch-Statistik
// ---------------------------------------------------------------------------

export interface StatVisit {
  hutRef: string;
  date: string | null;
  nights: number;
  kind: HutStayKind;
  season: Season | null;
  rating: number | null;
}

export interface HutBookStats {
  /** Verschiedene Huetten (Besuche insgesamt). */
  huts: number;
  visits: number;
  nights: number;
  overnightHuts: number;
  stopHuts: number;
  summerVisits: number;
  winterVisits: number;
  /** Naechte je Jahr (aufsteigend). */
  byYear: { year: number; visits: number; nights: number }[];
  favorite: { hutRef: string; visits: number; nights: number; avgRating: number | null } | null;
  /** Meistbesuchte Huetten (nach Besuchen, dann Naechten). */
  top: { hutRef: string; visits: number; nights: number; avgRating: number | null }[];
}

/**
 * Kennzahlen des Huettenbuchs. Lieblingshuette: beste Durchschnittsbewertung (nur bewertete Besuche),
 * bei Gleichstand mehr Besuche, dann mehr Naechte; ohne Bewertungen die meistbesuchte Huette.
 */
export function computeHutBookStats(visits: readonly StatVisit[]): HutBookStats {
  const perHut = new Map<string, { visits: number; nights: number; ratings: number[]; overnight: boolean; stop: boolean }>();
  const years = new Map<number, { visits: number; nights: number }>();
  let nights = 0;
  let summer = 0;
  let winter = 0;
  for (const v of visits) {
    const e = perHut.get(v.hutRef) ?? { visits: 0, nights: 0, ratings: [], overnight: false, stop: false };
    e.visits++;
    e.nights += v.nights;
    if (v.rating != null) e.ratings.push(v.rating);
    if (v.kind === "overnight") e.overnight = true;
    else e.stop = true;
    perHut.set(v.hutRef, e);
    nights += v.nights;
    if (v.season === "summer") summer++;
    if (v.season === "winter") winter++;
    if (v.date) {
      const y = Number(v.date.slice(0, 4));
      const ye = years.get(y) ?? { visits: 0, nights: 0 };
      ye.visits++;
      ye.nights += v.nights;
      years.set(y, ye);
    }
  }
  const rows = [...perHut].map(([hutRef, e]) => ({
    hutRef,
    visits: e.visits,
    nights: e.nights,
    avgRating: e.ratings.length ? e.ratings.reduce((a, b) => a + b, 0) / e.ratings.length : null,
  }));
  const byVisits = [...rows].sort((a, b) => b.visits - a.visits || b.nights - a.nights || a.hutRef.localeCompare(b.hutRef));
  const rated = rows.filter((r) => r.avgRating != null);
  const favorite = rated.length
    ? [...rated].sort((a, b) => b.avgRating! - a.avgRating! || b.visits - a.visits || b.nights - a.nights || a.hutRef.localeCompare(b.hutRef))[0]!
    : (byVisits[0] ?? null);
  return {
    huts: perHut.size,
    visits: visits.length,
    nights,
    overnightHuts: [...perHut.values()].filter((e) => e.overnight).length,
    stopHuts: [...perHut.values()].filter((e) => e.stop).length,
    summerVisits: summer,
    winterVisits: winter,
    byYear: [...years].sort((a, b) => a[0] - b[0]).map(([year, e]) => ({ year, ...e })),
    favorite,
    top: byVisits.slice(0, 5),
  };
}
