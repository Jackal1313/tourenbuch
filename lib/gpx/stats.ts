import { haversine } from './geo';
import type { StatsOptions, TrackPoint, TrackStats } from './types';

/**
 * Track statistics, ported from the original viewer.
 * Ascent/descent: hysteresis on raw elevation — a change only counts once it
 * exceeds the threshold (default 3 m) relative to the last counted reference.
 * Pass `TrackPoint[][]` (segments) to reset the reference per segment, so a gap
 * between segments is not counted as a climb.
 */
export function computeStats(
  input: TrackPoint[] | TrackPoint[][],
  options: StatsOptions = {},
): TrackStats {
  const threshold = options.elevationThresholdM ?? 3;
  const movingThreshold = options.movingSpeedThreshold ?? 0.5;
  const segments: TrackPoint[][] =
    input.length > 0 && Array.isArray(input[0]) ? (input as TrackPoint[][]) : [input as TrackPoint[]];

  let pointCount = 0;
  let distanceM = 0;
  let ascentM = 0;
  let descentM = 0;
  let minEleM: number | undefined;
  let maxEleM: number | undefined;
  let movingMs = 0;
  let startTime: number | undefined;
  let endTime: number | undefined;
  let highest: TrackStats['highestPoint'];
  let first: TrackPoint | undefined;
  let last: TrackPoint | undefined;

  for (const seg of segments) {
    let reference: number | undefined;
    for (let i = 0; i < seg.length; i++) {
      const p = seg[i]!;
      pointCount++;
      first ??= p;
      last = p;

      if (p.ele !== undefined) {
        if (minEleM === undefined || p.ele < minEleM) minEleM = p.ele;
        if (maxEleM === undefined || p.ele > maxEleM) {
          maxEleM = p.ele;
          highest = { lat: p.lat, lon: p.lon, ele: p.ele };
        }
        if (reference === undefined) reference = p.ele;
        else if (p.ele - reference > threshold) {
          ascentM += p.ele - reference;
          reference = p.ele;
        } else if (reference - p.ele > threshold) {
          descentM += reference - p.ele;
          reference = p.ele;
        }
      }

      if (p.time !== undefined) {
        if (startTime === undefined || p.time < startTime) startTime = p.time;
        if (endTime === undefined || p.time > endTime) endTime = p.time;
      }

      if (i === 0) continue;
      const prev = seg[i - 1]!;
      const step = haversine(prev, p);
      distanceM += step;
      if (prev.time !== undefined && p.time !== undefined) {
        const dt = p.time - prev.time;
        if (dt > 0 && (step / dt) * 1000 >= movingThreshold) movingMs += dt;
      }
    }
  }

  const stats: TrackStats = { pointCount, distanceM, ascentM, descentM };
  if (minEleM !== undefined) stats.minEleM = minEleM;
  if (maxEleM !== undefined) stats.maxEleM = maxEleM;
  if (startTime !== undefined && endTime !== undefined) {
    stats.startTime = startTime;
    stats.endTime = endTime;
    if (endTime > startTime) stats.durationS = (endTime - startTime) / 1000;
  }
  if (movingMs > 0) stats.movingTimeS = movingMs / 1000;
  if (highest) stats.highestPoint = highest;
  if (first) stats.startPoint = pick(first);
  if (last) stats.endPoint = pick(last);
  return stats;
}

function pick(p: TrackPoint): { lat: number; lon: number; ele?: number } {
  return p.ele === undefined ? { lat: p.lat, lon: p.lon } : { lat: p.lat, lon: p.lon, ele: p.ele };
}
