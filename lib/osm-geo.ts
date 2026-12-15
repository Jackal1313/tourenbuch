// Shared helpers for lib/peaks.ts and lib/huts-osm.ts (server-side only).
// TODO: add `import 'server-only'` once this lives in the Next.js repo.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import KDBush from 'kdbush';
import { around, distance } from 'geokdbush';

export interface TrackPoint {
  lat: number;
  lon: number;
  ele?: number;
}

export function loadGz<T>(file: string): T[] {
  return JSON.parse(gunzipSync(readFileSync(join(process.cwd(), 'data', file))).toString('utf8')) as T[];
}

export function buildIndex(items: { lat: number; lon: number }[]): KDBush {
  const idx = new KDBush(items.length);
  for (const it of items) idx.add(it.lon, it.lat);
  idx.finish();
  return idx;
}

/** Lowercase, strip accents, ß->ss, ae/oe/ue-folding is NOT done (umlaut -> base letter), non-alphanumerics -> single space. */
export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Also fold "ue"->"u", "oe"->"o", "ae"->"a" so "Grossglockner"/"Gruenhorn"/"Grünhorn" all match. */
export function fold(s: string): string {
  return normalize(s).replace(/([aou])e/g, '$1');
}

/** Track vertices, densified so consecutive samples are at most `stepM` apart. Returns samples + cumulative distance (m). */
export function sampleTrack(points: TrackPoint[], stepM: number): { lat: number; lon: number; pos: number }[] {
  const out: { lat: number; lon: number; pos: number }[] = [];
  let pos = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i > 0) {
      const q = points[i - 1];
      const d = distance(q.lon, q.lat, p.lon, p.lat) * 1000;
      const n = Math.ceil(d / stepM);
      for (let k = 1; k < n; k++) {
        const t = k / n;
        out.push({ lat: q.lat + (p.lat - q.lat) * t, lon: q.lon + (p.lon - q.lon) * t, pos: pos + d * t });
      }
      pos += d;
    }
    out.push({ lat: p.lat, lon: p.lon, pos });
  }
  return out;
}

/**
 * Items within maxDistM of the track: for each, min distance and track position of the closest sample.
 * Returned sorted by position along the track.
 */
export function nearTrack<T extends { lat: number; lon: number }>(
  items: T[],
  index: KDBush,
  points: TrackPoint[],
  maxDistM: number,
): { item: T; distM: number; pos: number }[] {
  if (points.length === 0) return [];
  const best = new Map<number, { distM: number; pos: number }>();
  for (const s of sampleTrack(points, Math.max(maxDistM, 10))) {
    for (const id of around(index, s.lon, s.lat, Infinity, maxDistM / 1000)) {
      const d = distance(s.lon, s.lat, items[id].lon, items[id].lat) * 1000;
      const b = best.get(id);
      if (!b || d < b.distM) best.set(id, { distM: d, pos: s.pos });
    }
  }
  return [...best].map(([id, b]) => ({ item: items[id], ...b })).sort((a, b) => a.pos - b.pos);
}

export function nearestTo<T extends { lat: number; lon: number }>(
  items: T[],
  index: KDBush,
  lat: number,
  lon: number,
  maxDistM: number,
): T | null {
  const ids = around(index, lon, lat, 1, maxDistM / 1000);
  return ids.length ? items[ids[0]] : null;
}

/** Rank text matches: exact (0) < prefix (1) < word-prefix (2) < substring (3); -1 = no match. */
export function matchRank(candidates: string[], q: string): number {
  let best = -1;
  for (const c of candidates) {
    let r = -1;
    if (c === q) r = 0;
    else if (c.startsWith(q)) r = 1;
    else if (c.includes(' ' + q)) r = 2;
    else if (c.includes(q)) r = 3;
    if (r >= 0 && (best < 0 || r < best)) best = r;
  }
  return best;
}

export { distance };
