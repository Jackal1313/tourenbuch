/**
 * Reine Hilfsfunktionen rund um Strava-Aktivitaeten (client- und serverseitig nutzbar):
 * Vorauswahl-Filter, Zuordnung Sportart -> Tourtyp, Eingangszeile aus der Uebersicht,
 * Mini-Karte (SVG-Pfad) aus der summary_polyline.
 */
import { decodePolyline } from "../gpx/polyline";
import { simplifyTrack } from "../gpx/simplify";
import type { TourType } from "../types";

/** Bergsport-Sportarten: immer vorausgewaehlt. */
export const MOUNTAIN_SPORT_TYPES = [
  "Hike",
  "Walk",
  "TrailRun",
  "BackcountrySki",
  "NordicSki",
  "Snowshoe",
  "RockClimbing",
  "Mountaineering",
  "IceClimbing",
] as const;

/** Nur mit nennenswertem Anstieg vorausgewaehlt. */
export const CONDITIONAL_SPORT_TYPES = ["Run", "Ride", "EBikeRide", "MountainBikeRide", "EMountainBikeRide", "GravelRide"] as const;
export const CONDITIONAL_MIN_ASCENT_M = 300;

/** Ist die Aktivitaet ein Vorschlag fuers Tourenbuch (Vorauswahl im Eingang)? */
export function isSuggestedActivity(type: string, elevGainM: number | null | undefined): boolean {
  if ((MOUNTAIN_SPORT_TYPES as readonly string[]).includes(type)) return true;
  if ((CONDITIONAL_SPORT_TYPES as readonly string[]).includes(type)) return (elevGainM ?? 0) > CONDITIONAL_MIN_ASCENT_M;
  return false;
}

const TYPE_MAP: Record<string, TourType> = {
  Hike: "mountain_hike",
  Walk: "hike",
  TrailRun: "trail_run",
  Run: "trail_run",
  BackcountrySki: "ski_tour",
  Snowshoe: "snowshoe",
  RockClimbing: "climbing",
  IceClimbing: "ice_climbing",
  Mountaineering: "alpine",
  Ride: "bike",
  EBikeRide: "bike",
  MountainBikeRide: "bike",
  EMountainBikeRide: "bike",
  GravelRide: "bike",
};

/** Vorgeschlagener Tourtyp fuer eine Strava-Sportart. */
export function tourTypeForSport(type: string): TourType {
  return TYPE_MAP[type] ?? "other";
}

/** Deutsche Namen der haeufigsten Strava-Sportarten (sonst der Originalname). */
const SPORT_LABELS: Record<string, string> = {
  Hike: "Wandern",
  Walk: "Spaziergang",
  TrailRun: "Trailrun",
  Run: "Laufen",
  BackcountrySki: "Skitour",
  NordicSki: "Langlauf",
  AlpineSki: "Ski alpin",
  Snowboard: "Snowboard",
  Snowshoe: "Schneeschuh",
  RockClimbing: "Klettern",
  IceClimbing: "Eisklettern",
  Mountaineering: "Bergsteigen",
  Ride: "Rad",
  EBikeRide: "E-Bike",
  MountainBikeRide: "MTB",
  EMountainBikeRide: "E-MTB",
  GravelRide: "Gravel",
  VirtualRide: "Rolle",
  Swim: "Schwimmen",
  Workout: "Training",
  WeightTraining: "Krafttraining",
  Yoga: "Yoga",
};

export function sportLabel(type: string): string {
  return SPORT_LABELS[type] ?? type;
}

/** Werte einer Eingangszeile aus einer Strava-Uebersicht (SummaryActivity/DetailedActivity). */
export interface InboxSummary {
  activityId: number;
  name: string;
  type: string;
  startDate: Date;
  distance: number | null;
  elevGain: number | null;
  movingTime: number | null;
  summaryPolyline: string | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

export function inboxSummaryFromActivity(a: {
  id: number;
  name?: string | null;
  type?: string;
  sport_type?: string;
  start_date: string;
  distance?: number;
  total_elevation_gain?: number;
  moving_time?: number;
  map?: { summary_polyline?: string | null } | null;
}): InboxSummary | null {
  const startDate = new Date(a.start_date);
  if (!Number.isSafeInteger(a.id) || Number.isNaN(startDate.getTime())) return null;
  const moving = num(a.moving_time);
  return {
    activityId: a.id,
    name: (a.name ?? "").trim().slice(0, 300) || "Strava-Aktivität",
    type: (a.sport_type || a.type || "Workout").slice(0, 60),
    startDate,
    distance: num(a.distance),
    elevGain: num(a.total_elevation_gain),
    movingTime: moving == null ? null : Math.round(moving),
    summaryPolyline: a.map?.summary_polyline || null,
  };
}

/**
 * SVG-Pfad (viewBox 0 0 size size) fuer die Mini-Karte. Projektion: einfache equirektangulaere
 * Projektion mit cos(lat)-Korrektur, Seitenverhaeltnis erhalten, zentriert.
 */
export function polylineToSvgPath(polyline: string | null | undefined, size = 64, pad = 4): string | null {
  if (!polyline) return null;
  let pts;
  try {
    pts = decodePolyline(polyline);
  } catch {
    return null;
  }
  if (pts.length < 2) return null;
  if (pts.length > 60) pts = simplifyTrack(pts, 30);
  const lat0 = pts.reduce((s, p) => s + p.lat, 0) / pts.length;
  const k = Math.cos((lat0 * Math.PI) / 180);
  const xs = pts.map((p) => p.lon * k);
  const ys = pts.map((p) => -p.lat);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = Math.max(maxX - minX, maxY - minY) || 1e-9;
  const scale = (size - 2 * pad) / span;
  const offX = pad + (size - 2 * pad - (maxX - minX) * scale) / 2;
  const offY = pad + (size - 2 * pad - (maxY - minY) * scale) / 2;
  return xs
    .map((x, i) => `${i === 0 ? "M" : "L"}${((x - minX) * scale + offX).toFixed(1)} ${((ys[i]! - minY) * scale + offY).toFixed(1)}`)
    .join("");
}
