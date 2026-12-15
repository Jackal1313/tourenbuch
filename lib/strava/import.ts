/**
 * Bestaetigte Eingangszeile -> Tour (Job `strava.fetchStreams`).
 * Streams (latlng, altitude, time) werden wie ein GPX-Import verarbeitet (vereinfachter Track,
 * Profil, Gipfelvorschlaege, gzip-GPX im Blob-Speicher). Ohne Streams (manuelle Aktivitaet)
 * entsteht eine Tour aus den Uebersichtsdaten, ggf. mit grobem Track aus der summary_polyline.
 */
import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { berlinDate } from "../dates";
import { db } from "../db";
import { getInboxItem, markInboxImported, type StravaInboxRow } from "../db/repos/strava";
import { getUserGroupIds, saveTourWithRelations, type TourWrite } from "../db/repos/tours";
import { tours } from "../db/schema";
import { decodePolyline, toGpx, type ParsedTrack, type TrackPoint } from "../gpx";
import { blobKey, getBlobStore } from "../storage";
import { processParsedTrack, TrackImportError, type ProcessedTrack } from "../track-import";
import type { TourType, TourVisibility } from "../types";
import { TOUR_TYPES, TOUR_VISIBILITIES } from "../types";
import { enqueueWeatherFetch } from "../weather-service";
import { tourTypeForSport } from "./activities";
import { stravaGet, StravaNotFoundError, type StravaStreamSet } from "./api";

export interface ImportOptions {
  tourType?: TourType;
  visibility?: TourVisibility;
}

/** Streams -> Trackpunkte (Zeit absolut aus Startzeit + Offset). */
export function streamsToTrackPoints(streams: StravaStreamSet | null, startDate: Date): TrackPoint[] {
  const latlng = streams?.latlng?.data;
  if (!Array.isArray(latlng)) return [];
  const alt = streams?.altitude?.data;
  const time = streams?.time?.data;
  const t0 = startDate.getTime();
  const out: TrackPoint[] = [];
  latlng.forEach((ll, i) => {
    if (!Array.isArray(ll) || !Number.isFinite(ll[0]) || !Number.isFinite(ll[1])) return;
    const p: TrackPoint = { lat: ll[0], lon: ll[1] };
    const e = alt?.[i];
    if (typeof e === "number" && Number.isFinite(e)) p.ele = e;
    const t = time?.[i];
    if (typeof t === "number" && Number.isFinite(t)) p.time = t0 + t * 1000;
    out.push(p);
  });
  return out;
}

function processPoints(name: string, points: TrackPoint[], startDate: Date): ProcessedTrack | null {
  if (points.length < 2) return null;
  const parsed: ParsedTrack = { name, time: startDate.getTime(), points, segments: [points] };
  try {
    return processParsedTrack(parsed, toGpx(points, { name }));
  } catch (e) {
    if (e instanceof TrackImportError) return null;
    throw e;
  }
}

/** Tour-Felder aus Eingangszeile + (optional) verarbeitetem Track. */
export function tourFieldsFromActivity(
  row: Pick<StravaInboxRow, "activityId" | "name" | "type" | "startDate" | "distance" | "elevGain" | "movingTime">,
  processed: ProcessedTrack | null,
  opts: ImportOptions,
): TourWrite["fields"] {
  const round = (v: number | null | undefined) => (v == null ? null : Math.round(v));
  return {
    title: row.name,
    status: "done",
    date: berlinDate(row.startDate),
    startedAt: row.startDate,
    type: opts.tourType ?? tourTypeForSport(row.type),
    visibility: opts.visibility ?? "private",
    // Strava-Kennzahlen (korrigiert) bevorzugen, sonst aus dem Track
    distanceM: round(row.distance) ?? processed?.distanceM ?? null,
    ascentM: round(row.elevGain) ?? processed?.ascentM ?? null,
    descentM: processed?.descentM ?? null,
    durationS: processed?.durationS ?? row.movingTime ?? null,
    maxAltM: processed?.maxAltM ?? null,
    track: processed?.track ?? null,
    startPoint: processed?.startPoint ?? null,
    profile: processed?.profile ?? null,
    source: "strava",
    sourceUrl: `https://www.strava.com/activities/${row.activityId}`,
    externalId: String(row.activityId),
  };
}

export function parseImportOptions(raw: { tourType?: unknown; visibility?: unknown }): ImportOptions {
  return {
    tourType: (TOUR_TYPES as readonly unknown[]).includes(raw.tourType) ? (raw.tourType as TourType) : undefined,
    visibility: (TOUR_VISIBILITIES as readonly unknown[]).includes(raw.visibility) ? (raw.visibility as TourVisibility) : undefined,
  };
}

async function findStravaTour(userId: string, activityId: number): Promise<string | null> {
  const [t] = await db
    .select({ id: tours.id })
    .from(tours)
    .where(and(eq(tours.ownerId, userId), eq(tours.source, "strava"), eq(tours.externalId, String(activityId))))
    .limit(1);
  return t?.id ?? null;
}

function isUniqueViolation(e: unknown): boolean {
  const code = (e as { code?: string; cause?: { code?: string } })?.code ?? (e as { cause?: { code?: string } })?.cause?.code;
  return code === "23505";
}

export type ImportOutcome = "imported" | "linked" | "skipped";

/**
 * Importiert eine bestaetigte Eingangszeile. Nur Zeilen im Status `accepted` werden verarbeitet –
 * so landet nie etwas ohne Bestaetigung im Tourenbuch.
 */
export async function importAcceptedActivity(
  userId: string,
  activityId: number,
  accessToken: string,
  opts: ImportOptions = {},
): Promise<ImportOutcome> {
  const row = await getInboxItem(userId, activityId);
  if (!row || row.state !== "accepted") return "skipped";

  const existing = await findStravaTour(userId, activityId);
  if (existing) {
    await markInboxImported(userId, activityId, existing);
    return "linked";
  }

  let streams: StravaStreamSet | null = null;
  try {
    streams = await stravaGet<StravaStreamSet>(accessToken, `/activities/${activityId}/streams`, {
      keys: "latlng,altitude,time",
      key_by_type: "true",
    });
  } catch (e) {
    if (!(e instanceof StravaNotFoundError)) throw e;
  }

  let processed = processPoints(row.name, streamsToTrackPoints(streams, row.startDate), row.startDate);
  if (!processed && row.summaryPolyline) {
    // Keine Streams: grober Track aus der Uebersicht (ohne Hoehe/Zeit)
    let pts: TrackPoint[] = [];
    try {
      pts = decodePolyline(row.summaryPolyline);
    } catch {
      pts = [];
    }
    processed = processPoints(row.name, pts, row.startDate);
  }

  const fields = tourFieldsFromActivity(row, processed, opts);
  const id = randomUUID();
  const store = getBlobStore();
  let blobWritten = false;
  if (processed) {
    fields.gpxKey = blobKey.gpx(id);
    await store.put(blobKey.gpx(id), processed.gpxGz, "application/gzip");
    blobWritten = true;
  }
  const peaks = (processed?.suggestedPeaks ?? []).map((p) => ({ osmId: p.id, name: p.nameDe ?? p.name, ele: p.ele }));
  const shareGroupIds = fields.visibility === "groups" ? await getUserGroupIds(userId) : [];

  let saved;
  try {
    saved = await saveTourWithRelations(userId, null, { fields, difficulties: [], peaks, shareGroupIds }, id);
  } catch (e) {
    if (blobWritten) await store.delete(blobKey.gpx(id)).catch(() => {});
    if (isUniqueViolation(e)) {
      const other = await findStravaTour(userId, activityId);
      if (other) {
        await markInboxImported(userId, activityId, other);
        return "linked";
      }
    }
    throw e;
  }
  if (!saved) {
    if (blobWritten) await store.delete(blobKey.gpx(id)).catch(() => {});
    throw new Error("Tour konnte nicht gespeichert werden");
  }
  await markInboxImported(userId, activityId, saved.id);
  await enqueueWeatherFetch(saved);
  return "imported";
}
