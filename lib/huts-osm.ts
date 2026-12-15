// Huts from OSM (tourism=alpine_hut|wilderness_hut; nodes and ways-as-centroid), Alps extract. Server-side only.
import 'server-only';
//
// data/huts-osm.json.gz = gzipped JSON array of objects with short keys (built by scripts/build-osm-data.py):
//   i  OSM ref string "n123" (node) / "w456" (way)
//   n  name ("Biwak" for unnamed wilderness huts with ele)
//   k  kind: "a" = alpine_hut, "w" = wilderness_hut
//   e  elevation in meters (int) or null
//   la latitude, lo longitude (5 decimals; way = mean of its nodes)
//   Optional string fields (raw OSM values):
//   o operator, u website, p phone, m email, c capacity (capacity or beds),
//   wr winter_room, wc winter_room:capacity, sc self_catering, ac access (omitted when yes/permissive)
import { buildIndex, fold, loadGz, matchRank, nearTrack, type TrackPoint } from './osm-geo';
import type KDBush from 'kdbush';

export interface OsmHut {
  ref: string;
  name: string;
  kind: 'alpine_hut' | 'wilderness_hut';
  ele: number | null;
  lat: number;
  lon: number;
  operator?: string;
  website?: string;
  phone?: string;
  email?: string;
  capacity?: string;
  winterRoom?: string;
  winterRoomCapacity?: string;
  selfCatering?: string;
  access?: string;
}

interface Raw {
  i: string; n: string; k: 'a' | 'w'; e: number | null; la: number; lo: number;
  o?: string; u?: string; p?: string; m?: string; c?: string; wr?: string; wc?: string; sc?: string; ac?: string;
}
interface Store { huts: OsmHut[]; keys: string[]; index: KDBush }

let store: Store | null = null;

function get(): Store {
  if (store) return store;
  const huts: OsmHut[] = loadGz<Raw>('huts-osm.json.gz').map((r) => {
    const h: OsmHut = {
      ref: r.i, name: r.n, kind: r.k === 'a' ? 'alpine_hut' : 'wilderness_hut', ele: r.e, lat: r.la, lon: r.lo,
    };
    if (r.o) h.operator = r.o;
    if (r.u) h.website = r.u;
    if (r.p) h.phone = r.p;
    if (r.m) h.email = r.m;
    if (r.c) h.capacity = r.c;
    if (r.wr) h.winterRoom = r.wr;
    if (r.wc) h.winterRoomCapacity = r.wc;
    if (r.sc) h.selfCatering = r.sc;
    if (r.ac) h.access = r.ac;
    return h;
  });
  store = { huts, keys: huts.map((h) => fold(h.name)), index: buildIndex(huts) };
  return store;
}

export function allHutsOsm(): OsmHut[] {
  return get().huts;
}

/** Distinct huts within maxDistM of the track, ordered along the track. */
export function findHutsNearTrack(points: TrackPoint[], maxDistM = 100): OsmHut[] {
  const s = get();
  return nearTrack(s.huts, s.index, points, maxDistM).map((h) => h.item);
}

/** Accent/umlaut-insensitive name search; exact/prefix first, then alpine before wilderness, then ele desc. */
export function searchHutsOsm(query: string, limit = 10): OsmHut[] {
  const q = fold(query);
  if (!q) return [];
  const s = get();
  const res: { h: OsmHut; r: number }[] = [];
  for (let i = 0; i < s.huts.length; i++) {
    const r = matchRank([s.keys[i]], q);
    if (r >= 0) res.push({ h: s.huts[i], r });
  }
  res.sort((a, b) => a.r - b.r || (a.h.kind === b.h.kind ? 0 : a.h.kind === 'alpine_hut' ? -1 : 1) || (b.h.ele ?? -1) - (a.h.ele ?? -1));
  return res.slice(0, limit).map((x) => x.h);
}
