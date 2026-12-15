/**
 * GPX/FIT-Datei -> alles, was eine Tour daraus braucht (Kennzahlen, vereinfachter Track,
 * Hoehenprofil, Startpunkt, Gipfel-/Huettenvorschlaege, gzip-komprimiertes Original).
 * Nur serverseitig (Gipfeldaten werden per fs geladen).
 */
import "server-only";
import { gzipSync, strFromU8 } from "fflate";
import { gunzipLimited } from "./gpx/gunzip-limited";
import { computeStats, elevationProfile, parseTrackFile, simplifyTrack, toGpx, type ParsedTrack } from "./gpx";
import type { CatalogHut } from "./hut-utils";
import { findCatalogHutsNearTrack } from "./huts";
import { findPeaksNearTrack, type Peak } from "./peaks";
import { MAX_TRACK_BYTES } from "./tour-form";
import type { ElevationProfile, LngLat } from "./types";

export const TRACK_SIMPLIFY_TOLERANCE_M = 10;

export class TrackImportError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TrackImportError";
  }
}

export interface ProcessedTrack {
  title: string | null;
  distanceM: number;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  /** Startzeitpunkt (epoch ms) aus den Trackpunkten. */
  startedAtMs: number | null;
  /** Vereinfachter Track [lon, lat]. */
  track: LngLat[];
  startPoint: LngLat;
  profile: ElevationProfile | null;
  /** Stelle des hoechsten Punkts. */
  highest: { lat: number; lon: number; ele: number } | null;
  /** Anteil (0..1) der Strecke bis zum hoechsten Punkt (fuer die Gipfelzeit). */
  highestFraction: number | null;
  suggestedPeaks: Peak[];
  /** Huetten des Katalogs (Hutres + OSM) <= 100 m am Track. */
  suggestedHuts: CatalogHut[];
  /** GPX-Text (Original bzw. aus FIT erzeugt), gzip-komprimiert. */
  gpxGz: Uint8Array;
}

export async function processTrackFile(name: string, data: ArrayBuffer): Promise<ProcessedTrack> {
  if (data.byteLength === 0) throw new TrackImportError("Die Datei ist leer.");
  if (data.byteLength > MAX_TRACK_BYTES) throw new TrackImportError("Die Datei ist größer als 15 MB.");

  let parsed;
  try {
    parsed = await parseTrackFile(name, data);
  } catch (e) {
    throw new TrackImportError((e as Error).message || "Die Datei konnte nicht gelesen werden.");
  }
  // Original als GPX ablegen: GPX bleibt unveraendert, FIT wird nach GPX umgewandelt.
  const lower = name.toLowerCase().replace(/\.gz$/, "");
  let gpxText: string;
  if (lower.endsWith(".gpx")) {
    let bytes = new Uint8Array(data);
    if (name.toLowerCase().endsWith(".gz")) bytes = gunzipLimited(bytes); // bereits oben geprueft
    gpxText = strFromU8(bytes);
  } else {
    gpxText = toGpx(
      parsed.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)),
      { name: parsed.name },
    );
  }

  return processParsedTrack(parsed, gpxText);
}

/**
 * Gemeinsame Verarbeitung bereits gelesener Trackpunkte (Datei-Upload, Strava-Streams):
 * Kennzahlen, vereinfachter Track, Profil, Gipfel-/Huettenvorschlaege, gzip-GPX.
 */
export function processParsedTrack(parsed: ParsedTrack, gpxText: string): ProcessedTrack {
  const points = parsed.points.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon));
  if (points.length < 2) throw new TrackImportError("Die Datei enthält keinen Track mit mindestens zwei Punkten.");

  const stats = computeStats(parsed.segments.map((s) => s.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon))));
  const simplified = simplifyTrack(points, TRACK_SIMPLIFY_TOLERANCE_M);
  const track: LngLat[] = simplified.map((p) => [p.lon, p.lat]);
  const samples = elevationProfile(points, 300);
  const profile: ElevationProfile | null = samples.length >= 2 ? { points: samples.map((s) => [s.d, s.e]) } : null;

  let highestFraction: number | null = null;
  if (profile && stats.maxEleM !== undefined) {
    const total = profile.points[profile.points.length - 1]![0];
    let best = profile.points[0]!;
    for (const p of profile.points) if (p[1] > best[1]) best = p;
    highestFraction = total > 0 ? best[0] / total : null;
  }

  const start = stats.startPoint ?? { lat: points[0]!.lat, lon: points[0]!.lon };
  return {
    title: parsed.name?.trim() || null,
    distanceM: Math.round(stats.distanceM),
    ascentM: stats.maxEleM !== undefined ? Math.round(stats.ascentM) : null,
    descentM: stats.maxEleM !== undefined ? Math.round(stats.descentM) : null,
    durationS: stats.movingTimeS !== undefined || stats.durationS !== undefined ? Math.round(stats.durationS ?? stats.movingTimeS!) : null,
    maxAltM: stats.maxEleM !== undefined ? Math.round(stats.maxEleM) : null,
    startedAtMs: stats.startTime ?? parsed.time ?? null,
    track,
    startPoint: [start.lon, start.lat],
    profile,
    highest: stats.highestPoint ?? null,
    highestFraction,
    suggestedPeaks: findPeaksNearTrack(points),
    suggestedHuts: findCatalogHutsNearTrack(points),
    gpxGz: gzipSync(new TextEncoder().encode(gpxText), { level: 6 }),
  };
}
