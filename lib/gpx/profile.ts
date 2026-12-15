import { haversine } from './geo';
import type { ProfileSample, TrackPoint } from './types';

const SMOOTHING_WINDOW = 5;

/** Centred moving average over defined elevations (same as the original analysis). */
function smooth(eles: (number | undefined)[], window: number): (number | undefined)[] {
  const half = Math.floor(window / 2);
  return eles.map((v, i) => {
    if (v === undefined) return undefined;
    let sum = 0;
    let count = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(eles.length - 1, i + half); j++) {
      const x = eles[j];
      if (x !== undefined) {
        sum += x;
        count++;
      }
    }
    return count > 0 ? sum / count : v;
  });
}

/**
 * Compact elevation profile: `d` = cumulative distance in metres (integer),
 * `e` = smoothed elevation in metres (0.1 precision), at most `maxSamples`
 * entries spaced evenly along the distance axis. Empty if no elevation data.
 */
export function elevationProfile(points: TrackPoint[], maxSamples = 300): ProfileSample[] {
  const dist: number[] = [];
  let total = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) total += haversine(points[i - 1]!, points[i]!);
    dist.push(total);
  }
  const eles = smooth(
    points.map((p) => p.ele),
    SMOOTHING_WINDOW,
  );
  const d: number[] = [];
  const e: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const v = eles[i];
    if (v !== undefined) {
      d.push(dist[i]!);
      e.push(v);
    }
  }
  const fmt = (dd: number, ee: number): ProfileSample => ({
    d: Math.round(dd),
    e: Math.round(ee * 10) / 10,
  });

  if (d.length === 0 || maxSamples < 1) return [];
  if (d.length <= maxSamples || maxSamples === 1) {
    return d.length <= maxSamples ? d.map((x, i) => fmt(x, e[i]!)) : [fmt(d[0]!, e[0]!)];
  }

  const out: ProfileSample[] = [];
  const startD = d[0]!;
  const span = d[d.length - 1]! - startD;
  if (span <= 0) return [fmt(startD, e[0]!)];
  let j = 0;
  for (let s = 0; s < maxSamples; s++) {
    const target = startD + (span * s) / (maxSamples - 1);
    while (j < d.length - 2 && d[j + 1]! < target) j++;
    const d0 = d[j]!;
    const d1 = d[j + 1]!;
    const t = d1 > d0 ? Math.min(1, Math.max(0, (target - d0) / (d1 - d0))) : 0;
    out.push(fmt(target, e[j]! + t * (e[j + 1]! - e[j]!)));
  }
  return out;
}
