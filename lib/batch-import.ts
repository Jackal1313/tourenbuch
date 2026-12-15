/**
 * Mehrfach-Import von GPX/FIT-Dateien: reine Logik (Dateipruefung, Titelvorschlag, Dubletten,
 * Zeilenvalidierung). Client- und serverseitig nutzbar, ohne Netz und ohne Datenbank.
 */
import { z } from "zod";
import { MAX_COMPANIONS, parseCompanionInput } from "./companions";
import { isIsoDate } from "./dates";
import { MAX_TRACK_BYTES } from "./tour-form";
import { isHutRef, TOUR_TYPES } from "./types";

/** Hoechstzahl Dateien je Durchgang. */
export const MAX_BATCH_FILES = 20;

/** Zulaessige Abweichung der Distanz fuer den Dublettenhinweis (5 %). */
export const DUPLICATE_DISTANCE_TOLERANCE = 0.05;

export type BatchKind = "idea" | "done";

export function parseBatchKind(v: string | string[] | undefined): BatchKind {
  const s = Array.isArray(v) ? v[0] : v;
  return s === "done" ? "done" : "idea";
}

const TRACK_NAME = /\.(gpx|fit)(\.gz)?$/i;

/** Fehlermeldung zu einer Datei (Typ/Groesse) oder null, wenn sie verarbeitet werden kann. */
export function checkBatchFile(name: string, size: number): string | null {
  if (!TRACK_NAME.test(name)) return "Nur GPX- oder FIT-Dateien (auch .gz) sind erlaubt.";
  if (size <= 0) return "Die Datei ist leer.";
  if (size > MAX_TRACK_BYTES) return "Die Datei ist größer als 15 MB.";
  return null;
}

/** Aus der Auswahl hoechstens `max - already` Dateien nehmen; der Rest wird gemeldet. */
export function limitBatchFiles<T>(files: readonly T[], already = 0, max = MAX_BATCH_FILES): { accepted: T[]; skipped: number } {
  const room = Math.max(0, max - already);
  return { accepted: files.slice(0, room), skipped: Math.max(0, files.length - room) };
}

/** `Mein_Gipfel-Tag.gpx.gz` -> `Mein Gipfel Tag`. */
export function titleFromFileName(fileName: string): string {
  return fileName
    .replace(/\.gz$/i, "")
    .replace(/\.(gpx|fit)$/i, "")
    .replace(/[_]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Dateinamen wie `activity_123456`, `track`, `route (2)` taugen nicht als Titel. */
function isGenericName(name: string): boolean {
  const n = name.toLowerCase().replace(/[^a-zäöüß ]/g, " ").replace(/\s+/g, " ").trim();
  return n === "" || /^(activity|aktivit(a|ä)t|track|route|tour|import|workout|new|neu|unbenannt|untitled|gpx|fit)( .*)?$/.test(n);
}

/** Titelvorschlag: GPX-Name, sonst Dateiname, sonst (bei generischem Namen) hoechster Gipfelvorschlag. */
export function suggestTitle(gpxName: string | null, fileName: string, peakNames: readonly string[] = []): string {
  const fromGpx = gpxName?.replace(/\s+/g, " ").trim();
  if (fromGpx && !isGenericName(fromGpx)) return fromGpx.slice(0, 200);
  const fromFile = titleFromFileName(fileName);
  if (fromFile && !isGenericName(fromFile)) return fromFile.slice(0, 200);
  if (peakNames[0]) return `${peakNames[0]}-Tour`.slice(0, 200);
  return (fromGpx || fromFile || "Tour").slice(0, 200);
}

/** Gleiches Datum und Distanz innerhalb von +-5 % (jeweils beide vorhanden). */
export function isLikelyDuplicate(
  a: { date: string | null | undefined; distanceM: number | null | undefined },
  b: { date: string | null | undefined; distanceM: number | null | undefined },
): boolean {
  if (!a.date || !b.date || a.date !== b.date) return false;
  if (!a.distanceM || !b.distanceM || a.distanceM <= 0 || b.distanceM <= 0) return false;
  return Math.abs(a.distanceM - b.distanceM) <= DUPLICATE_DISTANCE_TOLERANCE * Math.max(a.distanceM, b.distanceM);
}

/** Dubletten innerhalb des Durchgangs: Schluessel -> Schluessel der aehnlichen anderen Zeilen. */
export function findBatchInternalDuplicates(
  rows: readonly { key: string; date: string | null; distanceM: number | null }[],
): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (let i = 0; i < rows.length; i++) {
    for (let j = i + 1; j < rows.length; j++) {
      if (!isLikelyDuplicate(rows[i]!, rows[j]!)) continue;
      out.set(rows[i]!.key, [...(out.get(rows[i]!.key) ?? []), rows[j]!.key]);
      out.set(rows[j]!.key, [...(out.get(rows[j]!.key) ?? []), rows[i]!.key]);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Zeilen zum Speichern
// ---------------------------------------------------------------------------

export const batchRowSchema = z.object({
  title: z.string().trim().min(1, "Bitte einen Titel eingeben.").max(200),
  /** ISO-Datum; bei `done` Pflicht, bei `idea` optional. */
  date: z
    .string()
    .refine(isIsoDate, "Ungültiges Datum.")
    .nullish(),
  type: z.enum(TOUR_TYPES),
  peaks: z
    .array(
      z.object({
        osmId: z.number().int().positive().nullish(),
        name: z.string().trim().min(1).max(200),
        ele: z.number().int().min(-500).max(9000).nullish(),
      }),
    )
    .max(30)
    .default([]),
  huts: z
    .array(z.object({ ref: z.string().refine(isHutRef, "Ungültige Hütte.") }))
    .max(40)
    .default([]),
  /** Begleitung ({userId} | {name}); nur bei gemachten Touren wirksam. Ungueltige Eintraege fallen weg. */
  companions: z
    .array(z.record(z.string(), z.unknown()))
    .max(MAX_COMPANIONS)
    .default([])
    .transform((c) => parseCompanionInput(c)),
});
export type BatchRow = z.infer<typeof batchRowSchema>;

/** Fehlermeldung (deutsch) oder null. */
export function validateBatchRow(kind: BatchKind, input: unknown): { ok: true; row: BatchRow } | { ok: false; error: string } {
  const parsed = batchRowSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen." };
  const row = parsed.data;
  if (kind === "done" && !row.date) return { ok: false, error: "Für eine gemachte Tour wird ein Datum benötigt." };
  return { ok: true, row: { ...row, date: row.date || null } };
}

/** Ergebnis je Zeile nach dem Speichern. */
export type BatchRowResult = { index: number; ok: true; tourId: string; title: string } | { index: number; ok: false; error: string; title: string };
