/**
 * Validierung des Tourformulars (zod), client- und serverseitig nutzbar.
 * `parseTourFormData` wandelt FormData (Textfelder + JSON-Felder `peaks`/`difficulties`)
 * in ein geprueftes `TourInput` mit DB-Einheiten (m, s).
 */
import { z } from "zod";
import { parseCompanionJson, type CompanionInput } from "./companions";
import { isIsoDate, parseDuration } from "./dates";
import { rawDateErrorForPrefix, rawInputError } from "./de-date-input";
import { isValidGrade } from "./difficulty";
import { MAX_NIGHTS } from "./hut-visits";
import { DIFFICULTY_SCALES, HUT_STAY_KINDS, TOUR_STATUSES, TOUR_TYPES, TOUR_VISIBILITIES, isHutRef } from "./types";

export const MAX_TRACK_BYTES = 15 * 1024 * 1024;

const emptyToUndef = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);

/** Zahl aus Text; Dezimalkomma erlaubt; leer -> undefined. */
const optNumber = (min: number, max: number) =>
  z.preprocess(
    (v) => {
      v = emptyToUndef(v);
      return typeof v === "string" ? Number(v.trim().replace(",", ".")) : v;
    },
    z.number({ error: "Bitte eine Zahl eingeben." }).min(min, `Mindestens ${min}.`).max(max, `Höchstens ${max}.`).optional(),
  );

const optText = (max: number) =>
  z.preprocess((v) => (typeof v === "string" && v.trim() === "" ? undefined : v), z.string().trim().max(max).optional());

const optDate = z.preprocess(
  emptyToUndef,
  z
    .string()
    .refine(isIsoDate, "Ungültiges Datum.")
    .optional(),
);

const scaleSchema = z.enum(DIFFICULTY_SCALES);

export const difficultySchema = z
  .object({ scale: scaleSchema, grade: z.string().trim().min(1).max(40) })
  .refine((d) => isValidGrade(d.scale, d.grade), { message: "Ungültiger Grad für diese Skala.", path: ["grade"] });

export const peakRouteSchema = z.object({
  /** Vorhandene Route aus dem Katalog. */
  routeId: z.uuid().nullish(),
  name: z.string().trim().min(1).max(200),
  /** Nur bei neuen Routen: Standard-Schwierigkeit fuer den Katalog. */
  scale: scaleSchema.nullish(),
  grade: z.string().trim().max(40).nullish(),
});

export const peakInputSchema = z.object({
  osmId: z.number().int().positive().nullish(),
  name: z.string().trim().min(1, "Gipfelname fehlt.").max(200),
  ele: z.number().int().min(-500).max(9000).nullish(),
  up: peakRouteSchema.nullish(),
  down: peakRouteSchema.nullish(),
});

/** Huette einer Tour; `createVisit` = Besuch im Huettenbuch eintragen (im Formular bestaetigt). */
export const hutInputSchema = z.object({
  ref: z.string().refine(isHutRef, "Ungültige Hütte."),
  kind: z.enum(HUT_STAY_KINDS),
  date: z
    .string()
    .refine(isIsoDate, "Ungültiges Datum.")
    .nullish(),
  nights: z.number().int().min(0).max(MAX_NIGHTS).nullish(),
  createVisit: z.boolean().default(false),
});

export const tourFormSchema = z
  .object({
    title: z.string().trim().min(1, "Bitte einen Titel eingeben.").max(200),
    status: z.enum(TOUR_STATUSES),
    date: optDate,
    endDate: optDate,
    startTime: z.preprocess(emptyToUndef, z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Uhrzeit als HH:MM.").optional()),
    type: z.enum(TOUR_TYPES),
    distanceKm: optNumber(0, 3000),
    ascentM: optNumber(0, 30000),
    descentM: optNumber(0, 30000),
    duration: z.preprocess(
      emptyToUndef,
      z
        .string()
        .refine((v) => parseDuration(v) !== null, "Dauer als h:mm, z. B. 5:30.")
        .optional(),
    ),
    maxAltM: optNumber(-500, 9000),
    notes: optText(20000),
    rating: optNumber(1, 5),
    visibility: z.enum(TOUR_VISIBILITIES),
    /** Gemachte Tour abgebrochen (nur bei status = done wirksam). */
    aborted: z.boolean().default(false),
    difficulties: z.array(difficultySchema).max(10).default([]),
    peaks: z.array(peakInputSchema).max(30).default([]),
    huts: z.array(hutInputSchema).max(40).default([]),
  })
  .superRefine((v, ctx) => {
    if (v.endDate && !v.date) ctx.addIssue({ code: "custom", path: ["date"], message: "Für ein Enddatum wird ein Startdatum benötigt." });
    if (v.date && v.endDate && v.endDate < v.date)
      ctx.addIssue({ code: "custom", path: ["endDate"], message: "Das Ende liegt vor dem Start." });
    if (v.startTime && !v.date) ctx.addIssue({ code: "custom", path: ["startTime"], message: "Für eine Uhrzeit wird ein Datum benötigt." });
    if (v.rating != null && !Number.isInteger(v.rating)) ctx.addIssue({ code: "custom", path: ["rating"], message: "Ganze Sterne 1–5." });
  });

export type TourFormValues = z.infer<typeof tourFormSchema>;

/** Wie in der Datenbank gespeichert (m, s). */
export interface TourInput {
  title: string;
  status: TourFormValues["status"];
  date: string | null;
  endDate: string | null;
  startTime: string | null;
  type: TourFormValues["type"];
  distanceM: number | null;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  notes: string | null;
  rating: number | null;
  visibility: TourFormValues["visibility"];
  aborted: boolean;
  difficulties: z.infer<typeof difficultySchema>[];
  peaks: z.infer<typeof peakInputSchema>[];
  huts: z.infer<typeof hutInputSchema>[];
  /** Begleitung (nur bei gemachten Touren sinnvoll; die Action ignoriert sie sonst). */
  companions: CompanionInput[];
}

export function toTourInput(v: TourFormValues, companions: CompanionInput[] = []): TourInput {
  return {
    title: v.title,
    status: v.status,
    date: v.date ?? null,
    endDate: v.endDate ?? null,
    startTime: v.startTime ?? null,
    type: v.type,
    distanceM: v.distanceKm == null ? null : Math.round(v.distanceKm * 1000),
    ascentM: v.ascentM == null ? null : Math.round(v.ascentM),
    descentM: v.descentM == null ? null : Math.round(v.descentM),
    durationS: v.duration ? parseDuration(v.duration) : null,
    maxAltM: v.maxAltM == null ? null : Math.round(v.maxAltM),
    notes: v.notes ?? null,
    rating: v.rating ?? null,
    visibility: v.visibility,
    aborted: v.status === "done" && v.aborted,
    difficulties: v.difficulties,
    peaks: v.peaks,
    huts: v.huts,
    companions,
  };
}

export type FieldErrors = Record<string, string>;

export type ParseResult = { ok: true; input: TourInput } | { ok: false; message: string; fieldErrors: FieldErrors };

function jsonField(formData: FormData, name: string): unknown {
  const raw = formData.get(name);
  if (typeof raw !== "string" || !raw.trim()) return [];
  try {
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

/** Erste Fehlermeldung je Feldpfad (`peaks.0.name` -> Schluessel `peaks`). */
export function fieldErrorsFromZod(error: z.ZodError): FieldErrors {
  const out: FieldErrors = {};
  for (const issue of error.issues) {
    const key = String(issue.path[0] ?? "form");
    out[key] ??= issue.message;
  }
  return out;
}

export function parseTourFormData(formData: FormData): ParseResult {
  const raw: Record<string, unknown> = {};
  for (const key of [
    "title",
    "status",
    "date",
    "endDate",
    "startTime",
    "type",
    "distanceKm",
    "ascentM",
    "descentM",
    "duration",
    "maxAltM",
    "notes",
    "rating",
    "visibility",
  ]) {
    const v = formData.get(key);
    if (typeof v === "string") raw[key] = v;
  }
  raw.aborted = formData.get("aborted") === "on" || formData.get("aborted") === "1";
  raw.difficulties = jsonField(formData, "difficulties");
  raw.peaks = jsonField(formData, "peaks");
  raw.huts = jsonField(formData, "huts");
  // Ungueltige Datums-/Zeiteingabe nicht still als "leer" speichern (Rohtext aus DateInputDE/TimeInputDE).
  const rawErrors: FieldErrors = {};
  for (const [name, kind] of [["date", "date"], ["endDate", "date"], ["startTime", "time"]] as const) {
    const err = rawInputError(formData, name, kind);
    if (err) rawErrors[name] = err;
  }
  const hutDateError = rawDateErrorForPrefix(formData, "hutdate-");
  if (hutDateError) rawErrors.huts = `Hütten: ${hutDateError}`;
  const companionsRaw = formData.get("companions");
  const companions = parseCompanionJson(typeof companionsRaw === "string" ? companionsRaw : null);
  if (companions === null) rawErrors.companions = "Die Begleitung konnte nicht gelesen werden.";
  const parsed = tourFormSchema.safeParse(raw);
  if (!parsed.success || Object.keys(rawErrors).length) {
    const fieldErrors = { ...(parsed.success ? {} : fieldErrorsFromZod(parsed.error)), ...rawErrors };
    return { ok: false, message: Object.values(fieldErrors)[0] ?? "Bitte die Eingaben prüfen.", fieldErrors };
  }
  return { ok: true, input: toTourInput(parsed.data, companions ?? []) };
}
