/**
 * Position entlang eines Tracks aus der Strecke des Hoehenprofils.
 * Rein (client-tauglich): Profil und vereinfachter Track haben leicht verschiedene Laengen,
 * daher wird ueber den Streckenanteil abgebildet.
 */
import type { LngLat, ProfilePoint } from "./types";

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

function haversineM(a: LngLat, b: LngLat): number {
  const dLat = rad(b[1] - a[1]);
  const dLon = rad(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a[1])) * Math.cos(rad(b[1])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Kumulierte Strecke je Trackpunkt (m); erster Wert 0. */
export function cumulativeDistances(track: readonly LngLat[]): number[] {
  const out = [0];
  for (let i = 1; i < track.length; i++) out.push(out[i - 1]! + haversineM(track[i - 1]!, track[i]!));
  return out;
}

/** Punkt am Streckenanteil `fraction` (0..1) des Tracks (lineare Interpolation). */
export function pointAtFraction(track: readonly LngLat[], cum: readonly number[], fraction: number): LngLat | null {
  if (track.length === 0) return null;
  const total = cum[cum.length - 1]!;
  if (track.length === 1 || total <= 0) return track[0]!;
  const target = Math.min(1, Math.max(0, fraction)) * total;
  let lo = 0;
  let hi = cum.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid]! <= target) lo = mid;
    else hi = mid;
  }
  const span = cum[hi]! - cum[lo]!;
  const t = span > 0 ? (target - cum[lo]!) / span : 0;
  const a = track[lo]!;
  const b = track[hi]!;
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}

/** Position fuer die Profil-Distanz `distanceM`. */
export function pointAtProfileDistance(
  track: readonly LngLat[],
  cum: readonly number[],
  profile: readonly ProfilePoint[],
  distanceM: number,
): LngLat | null {
  const total = profile[profile.length - 1]?.[0] ?? 0;
  if (total <= 0) return null;
  return pointAtFraction(track, cum, distanceM / total);
}

/** Hoechster Punkt des Profils als Position auf dem Track. */
export function summitPoint(track: readonly LngLat[], cum: readonly number[], profile: readonly ProfilePoint[]): LngLat | null {
  if (!profile.length) return null;
  let best = profile[0]!;
  for (const p of profile) if (p[1] > best[1]) best = p;
  return pointAtProfileDistance(track, cum, profile, best[0]);
}
