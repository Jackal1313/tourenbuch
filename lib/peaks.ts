// Peaks from OSM (natural=peak|volcano with name), Alps extract. Server-side only.
import 'server-only';
//
// data/peaks.json.gz = gzipped JSON array of objects with short keys (built by scripts/build-osm-data.py):
//   i  OSM node id (number)
//   n  name
//   e  elevation in meters (int) or null  (values < 0 or > 4900 are nulled)
//   la latitude, lo longitude (5 decimals)
//   w  wikidata id (optional)
//   d  name:de (optional, only when different from n)
import { buildIndex, fold, loadGz, matchRank, nearestTo, nearTrack, distance, type TrackPoint } from './osm-geo';
import type KDBush from 'kdbush';

export type { TrackPoint };

export interface Peak {
  id: number;
  name: string;
  nameDe?: string;
  ele: number | null;
  lat: number;
  lon: number;
  wikidata?: string;
}

interface Raw { i: number; n: string; e: number | null; la: number; lo: number; w?: string; d?: string }
interface Store { peaks: Peak[]; keys: string[][]; index: KDBush }

let store: Store | null = null;

function get(): Store {
  if (store) return store;
  const peaks: Peak[] = loadGz<Raw>('peaks.json.gz').map((r) => ({
    id: r.i, name: r.n, ele: r.e, lat: r.la, lon: r.lo,
    ...(r.d ? { nameDe: r.d } : {}),
    ...(r.w ? { wikidata: r.w } : {}),
  }));
  const keys = peaks.map((p) => (p.nameDe ? [fold(p.name), fold(p.nameDe)] : [fold(p.name)]));
  store = { peaks, keys, index: buildIndex(peaks) };
  return store;
}

/**
 * Distinct peaks within maxDistM of the track, in order of first approach along the track.
 * Peaks closer than clusterM to each other are collapsed to the highest one.
 */
export function findPeaksNearTrack(points: TrackPoint[], maxDistM = 50, clusterM = 150): Peak[] {
  const s = get();
  const hits = nearTrack(s.peaks, s.index, points, maxDistM);
  const byEle = [...hits].sort((a, b) => (b.item.ele ?? -1) - (a.item.ele ?? -1));
  const kept: typeof hits = [];
  for (const h of byEle) {
    const clash = kept.some((k) => distance(k.item.lon, k.item.lat, h.item.lon, h.item.lat) * 1000 < clusterM);
    if (!clash) kept.push(h);
  }
  return kept.sort((a, b) => a.pos - b.pos).map((h) => h.item);
}

/** Accent/umlaut-insensitive search on name and name:de. Exact/prefix first, then by elevation desc. */
export function searchPeaks(query: string, limit = 10): Peak[] {
  const q = fold(query);
  if (!q) return [];
  const s = get();
  const res: { p: Peak; r: number }[] = [];
  for (let i = 0; i < s.peaks.length; i++) {
    const r = matchRank(s.keys[i], q);
    if (r >= 0) res.push({ p: s.peaks[i], r });
  }
  res.sort((a, b) => a.r - b.r || (b.p.ele ?? -1) - (a.p.ele ?? -1));
  return res.slice(0, limit).map((x) => x.p);
}

export function nearestPeak(lat: number, lon: number, maxDistM: number): Peak | null {
  const s = get();
  return nearestTo(s.peaks, s.index, lat, lon, maxDistM);
}

/** Gipfel per OSM-Node-ID (z. B. fuer Wetterort bei gespeicherten Touren). */
export function getPeakById(id: number): Peak | null {
  return get().peaks.find((p) => p.id === id) ?? null;
}
