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
import { around } from 'geokdbush';
import { peakKey } from './peak-book';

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

/** Ab dieser Isolation (km Abstand zum naechsten hoeheren Gipfel) gilt ein Gipfel als Hauptgipfel. */
export const MAIN_PEAK_ISOLATION_KM = 1.5;

export interface PeakRank {
  role: 'main' | 'sub';
  /** Naechster hoeherer Gipfel innerhalb der Schwelle, nur bei `sub`. */
  parent?: Peak;
  /** Abstand zum Elterngipfel in km, nur bei `sub`. */
  isolationKm?: number;
}

const ranks = new Map<number, PeakRank>();

/**
 * Haupt-/Nebengipfel allein aus dem Katalog: Nebengipfel = es gibt innerhalb von
 * `MAIN_PEAK_ISOLATION_KM` einen hoeheren Gipfel (bei gleicher Hoehe gewinnt die groessere ID).
 * Peaks ohne Hoehe zaehlen als Hauptgipfel (nicht verstecken). Ergebnis ist gecacht.
 */
export function rankPeak(peak: Peak): PeakRank {
  const hit = ranks.get(peak.id);
  if (hit) return hit;
  let rank: PeakRank = { role: 'main' };
  if (peak.ele != null) {
    const s = get();
    const own = peak.ele;
    const higher = (id: number) => {
      const e = s.peaks[id].ele;
      return e != null && (e > own || (e === own && s.peaks[id].id > peak.id));
    };
    const [i] = around(s.index, peak.lon, peak.lat, 1, MAIN_PEAK_ISOLATION_KM, higher);
    if (i != null) {
      const parent = s.peaks[i];
      rank = { role: 'sub', parent, isolationKm: distance(peak.lon, peak.lat, parent.lon, parent.lat) };
    }
  }
  ranks.set(peak.id, rank);
  return rank;
}

export interface UnvisitedPeak extends Peak {
  rank: PeakRank;
}

/**
 * Gipfel des Katalogs, die nicht im Gipfelbuch stehen (`visitedKeys` = `peakKey`s), ab `minEle`,
 * hoechste zuerst (`minEle` 0 = keine Einschraenkung, auch ohne Hoehe). `mainOnly` blendet Nebengipfel aus. `total` = Treffer vor der Kuerzung auf `limit`.
 */
export function listUnvisitedPeaks(opts: {
  visitedKeys: ReadonlySet<string>;
  minEle: number;
  mainOnly: boolean;
  query?: string;
  limit?: number;
}): { peaks: UnvisitedPeak[]; total: number } {
  const q = opts.query ? fold(opts.query) : '';
  const s = get();
  const out: Peak[] = [];
  for (let i = 0; i < s.peaks.length; i++) {
    const p = s.peaks[i];
    if (opts.minEle > 0 ? p.ele == null || p.ele < opts.minEle : false) continue;
    if (q && matchRank(s.keys[i], q) < 0) continue;
    if (opts.visitedKeys.has(`osm:${p.id}`) || opts.visitedKeys.has(peakKey({ osmId: null, name: p.name }))) continue;
    if (p.nameDe && opts.visitedKeys.has(peakKey({ osmId: null, name: p.nameDe }))) continue;
    // Rang nur berechnen, wenn er den Treffer entscheidet; sonst erst fuer die angezeigten
    if (opts.mainOnly && rankPeak(p).role === 'sub') continue;
    out.push(p);
  }
  out.sort((a, b) => (b.ele ?? -1) - (a.ele ?? -1) || a.name.localeCompare(b.name, 'de'));
  const peaks = out.slice(0, opts.limit ?? 200).map((p) => ({ ...p, rank: rankPeak(p) }));
  return { peaks, total: out.length };
}
