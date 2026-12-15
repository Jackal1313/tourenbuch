/**
 * Sammel-Speichern: je Zeile eine eigene Tour (Original-GPX wie im Einzelweg). Teil-Fehler
 * brechen den Rest nicht ab; jede Zeile liefert ein eigenes Ergebnis.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { DUPLICATE_DISTANCE_TOLERANCE, validateBatchRow, type BatchKind, type BatchRow, type BatchRowResult } from "./batch-import";
import { berlinDate } from "./dates";
import { and, eq, sql } from "drizzle-orm";
import { db } from "./db";
import { hutExists } from "./db/repos/huts";
import { tours } from "./db/schema";
import { saveTourWithRelations, type TourWrite } from "./db/repos/tours";
import { blobKey, getBlobStore } from "./storage";
import { processTrackFile, TrackImportError } from "./track-import";
import type { HutRef } from "./types";
import { enqueueWeatherFetch } from "./weather-service";

export interface BatchSaveItem {
  fileName: string;
  data: ArrayBuffer;
  /** Ungeprueftes Zeilenobjekt vom Client (wird hier validiert). */
  row: unknown;
}

export interface BatchSaveOutcome {
  results: BatchRowResult[];
  /** Mindestens eine gemachte Tour mit Wetterabruf wurde eingeplant. */
  weatherQueued: boolean;
}

const rowTitle = (row: unknown) => (typeof row === "object" && row && "title" in row ? String((row as { title: unknown }).title ?? "").slice(0, 200) : "");

async function saveOne(userId: string, kind: BatchKind, item: BatchSaveItem, row: BatchRow): Promise<{ tourId: string; queued: boolean }> {
  for (const h of row.huts) {
    if (!(await hutExists(h.ref))) throw new TrackImportError("Eine gewählte Hütte ist unbekannt.");
  }
  const processed = await processTrackFile(item.fileName, item.data);
  const trackStart = processed.startedAtMs ? new Date(processed.startedAtMs) : null;
  const date = row.date ?? null;
  // Startzeit nur uebernehmen, wenn das gewaehlte Datum zum Track passt
  const startedAt = trackStart && date && berlinDate(trackStart) === date ? trackStart : null;

  const id = randomUUID();
  const store = getBlobStore();
  const data: TourWrite = {
    fields: {
      title: row.title,
      status: kind,
      date,
      startedAt,
      type: row.type,
      distanceM: processed.distanceM,
      ascentM: processed.ascentM,
      descentM: processed.descentM,
      durationS: processed.durationS,
      maxAltM: processed.maxAltM,
      visibility: "private",
      aborted: false,
      track: processed.track,
      startPoint: processed.startPoint,
      profile: processed.profile,
      gpxKey: blobKey.gpx(id),
      source: "gpx",
    },
    difficulties: [],
    peaks: row.peaks.map((p) => ({ osmId: p.osmId ?? null, name: p.name, ele: p.ele ?? null })),
    huts: row.huts.map((h) => ({ hutRef: h.ref as HutRef, kind: "stop" as const, date: null, nights: 0, createVisit: false })),
    // Begleitung nur bei gemachten Touren
    companions: kind === "done" ? row.companions : undefined,
  };

  await store.put(blobKey.gpx(id), processed.gpxGz, "application/gzip");
  try {
    const saved = await saveTourWithRelations(userId, null, data, id);
    if (!saved) throw new Error("not saved");
    if (saved.status === "done" && saved.date) {
      await enqueueWeatherFetch(saved);
      return { tourId: saved.id, queued: true };
    }
    return { tourId: saved.id, queued: false };
  } catch (e) {
    await store.delete(blobKey.gpx(id)).catch(() => {});
    throw e;
  }
}

/** Zeilen nacheinander speichern. `index` in den Ergebnissen = Position in `items`. */
export async function saveBatchTours(userId: string, kind: BatchKind, items: readonly BatchSaveItem[]): Promise<BatchSaveOutcome> {
  const results: BatchRowResult[] = [];
  let weatherQueued = false;
  for (let index = 0; index < items.length; index++) {
    const item = items[index]!;
    const checked = validateBatchRow(kind, item.row);
    if (!checked.ok) {
      results.push({ index, ok: false, error: checked.error, title: rowTitle(item.row) });
      continue;
    }
    try {
      const r = await saveOne(userId, kind, item, checked.row);
      weatherQueued ||= r.queued;
      results.push({ index, ok: true, tourId: r.tourId, title: checked.row.title });
    } catch (e) {
      if (e instanceof TrackImportError) {
        results.push({ index, ok: false, error: e.message, title: checked.row.title });
      } else {
        console.error("[batch-save] Zeile fehlgeschlagen", e);
        results.push({ index, ok: false, error: "Die Tour konnte nicht gespeichert werden.", title: checked.row.title });
      }
    }
  }
  return { results, weatherQueued };
}

/** Eigene Touren mit gleichem Datum und Distanz innerhalb der Toleranz (Dublettenhinweis). */
export async function findOwnDuplicates(
  userId: string,
  candidates: readonly { key: string; date: string; distanceM: number }[],
): Promise<Record<string, { id: string; title: string; date: string | null }[]>> {
  const out: Record<string, { id: string; title: string; date: string | null }[]> = {};
  for (const c of candidates) {
    if (!c.date || !(c.distanceM > 0)) continue;
    const rows = await db
      .select({ id: tours.id, title: tours.title, date: tours.date })
      .from(tours)
      .where(
        and(
          eq(tours.ownerId, userId),
          eq(tours.date, c.date),
          sql`${tours.distanceM} is not null and abs(${tours.distanceM} - ${c.distanceM}::int) <= ${DUPLICATE_DISTANCE_TOLERANCE}::float8 * greatest(${tours.distanceM}, ${c.distanceM}::int)`,
        ),
      )
      .limit(3);
    if (rows.length) out[c.key] = rows;
  }
  return out;
}
