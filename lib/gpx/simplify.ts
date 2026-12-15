import type { TrackPoint } from './types';

const METERS_PER_DEG_LAT = 111320;

/** Indices kept by Douglas–Peucker in a local equirectangular projection (metres). */
export function simplifyIndices(points: TrackPoint[], toleranceM: number): number[] {
  const n = points.length;
  const all = (): number[] => Array.from({ length: n }, (_, i) => i);
  if (n <= 2 || !Number.isFinite(toleranceM) || toleranceM <= 0) return all();

  let latSum = 0;
  for (const p of points) latSum += p.lat;
  const lonScale = Math.cos((latSum / n) * (Math.PI / 180)) * METERS_PER_DEG_LAT;

  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    xs[i] = points[i]!.lon * lonScale;
    ys[i] = points[i]!.lat * METERS_PER_DEG_LAT;
  }

  const tolSq = toleranceM * toleranceM;
  const keep = new Uint8Array(n);
  keep[0] = 1;
  keep[n - 1] = 1;

  // Explicit stack: recursion would overflow on very long tracks.
  const stack: number[] = [0, n - 1];
  while (stack.length > 0) {
    const last = stack.pop() as number;
    const first = stack.pop() as number;
    if (last - first < 2) continue;

    const ax = xs[first]!;
    const ay = ys[first]!;
    const dx = xs[last]! - ax;
    const dy = ys[last]! - ay;
    const lenSq = dx * dx + dy * dy;

    let best = -1;
    let bestSq = tolSq;
    for (let i = first + 1; i < last; i++) {
      const px = xs[i]! - ax;
      const py = ys[i]! - ay;
      let distSq: number;
      if (lenSq === 0) distSq = px * px + py * py;
      else {
        const t = Math.min(1, Math.max(0, (px * dx + py * dy) / lenSq));
        const ox = px - t * dx;
        const oy = py - t * dy;
        distSq = ox * ox + oy * oy;
      }
      if (distSq > bestSq) {
        bestSq = distSq;
        best = i;
      }
    }
    if (best !== -1) {
      keep[best] = 1;
      stack.push(first, best, best, last);
    }
  }

  const out: number[] = [];
  for (let i = 0; i < n; i++) if (keep[i] === 1) out.push(i);
  return out;
}

/** Douglas–Peucker in metres. Kept points are returned unchanged (ele/time intact). */
export function simplifyTrack(points: TrackPoint[], toleranceM = 10): TrackPoint[] {
  return simplifyIndices(points, toleranceM).map((i) => points[i]!);
}
