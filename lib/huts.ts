/**
 * Huettenkatalog (Hutres + OSM) aus `data/huts.json.gz`: Laden, Suche (kdbush/geokdbush),
 * Vorschlaege am Track (<= 100 m) und Namens-Autocomplete. Nur serverseitig; die Datei wird
 * einmal pro Prozess gelesen. Eigene Eintraege und Korrekturen kommen aus der DB
 * (`lib/db/repos/huts.ts`), nicht von hier.
 *
 * Aufbau der Datei: `scripts/build-huts.ts`; Zusammenfuehrung: `lib/huts-merge.ts`.
 */
import "server-only";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import type KDBush from "kdbush";
import { fromRaw, matchHutNames, nameKey, type CatalogFile, type NameMatch } from "./huts-merge";
import { buildIndex, fold, matchRank, nearTrack, type TrackPoint } from "./osm-geo";
import type { CatalogHut } from "./hut-utils";

interface Store {
  huts: CatalogHut[];
  byRef: Map<string, CatalogHut>;
  /** Gefaltete Namen (ohne Umlaute/Akzente) fuer die Suche. */
  keys: string[];
  /** Kernnamen fuer den Abgleich importierter Namen. */
  cores: string[];
  index: KDBush;
  hasHutres: boolean;
  ranges: string[];
  clubs: string[];
}

let store: Store | null = null;

function get(): Store {
  if (store) return store;
  const file = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), "data", "huts.json.gz"))).toString("utf8")) as CatalogFile;
  const huts = file.huts.map(fromRaw);
  const distinct = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => Boolean(x)))].sort((a, b) => a.localeCompare(b, "de"));
  store = {
    huts,
    byRef: new Map(huts.map((h) => [h.ref, h])),
    keys: huts.map((h) => fold(h.name)),
    cores: huts.map((h) => nameKey(h.name)),
    index: buildIndex(huts),
    hasHutres: file.hutres,
    ranges: distinct(huts.map((h) => h.range)),
    clubs: distinct(huts.map((h) => h.club)),
  };
  return store;
}

export function allCatalogHuts(): CatalogHut[] {
  return get().huts;
}

export function getCatalogHut(ref: string): CatalogHut | undefined {
  return get().byRef.get(ref);
}

/** Katalog enthaelt Hutres-Daten (sonst nur OSM: keine Buchungswege, Kategorien, Vereine). */
export function catalogHasHutres(): boolean {
  return get().hasHutres;
}

export function catalogRanges(): string[] {
  return get().ranges;
}

export function catalogClubs(): string[] {
  return get().clubs;
}

const SRC_RANK: Record<string, number> = { hr: 0, hh: 0, caa: 1, osm: 2 };

/** Namenssuche ohne Umlaut-/Akzentempfindlichkeit; Treffer-Guete, dann Hutres vor OSM, dann Hoehe absteigend. */
export function searchCatalogHuts(query: string, limit = 10): CatalogHut[] {
  const q = fold(query);
  if (!q) return [];
  const s = get();
  const res: { h: CatalogHut; r: number }[] = [];
  for (let i = 0; i < s.huts.length; i++) {
    const r = matchRank([s.keys[i]!], q);
    if (r >= 0) res.push({ h: s.huts[i]!, r });
  }
  res.sort((a, b) => a.r - b.r || (SRC_RANK[a.h.src] ?? 9) - (SRC_RANK[b.h.src] ?? 9) || (b.h.ele ?? -1) - (a.h.ele ?? -1));
  return res.slice(0, limit).map((x) => x.h);
}

/** Huetten im Umkreis von `maxDistM` um den Track, in Reihenfolge entlang des Tracks (Vorschlag, <= 100 m). */
export function findCatalogHutsNearTrack(points: TrackPoint[], maxDistM = 100): CatalogHut[] {
  const s = get();
  return nearTrack(s.huts, s.index, points, maxDistM).map((h) => h.item);
}

/** Importierte Huettennamen (z. B. "Stuedlhuette") auf Katalogeintraege abbilden; nur eindeutige Treffer. */
export function matchCatalogHutNames(names: string[]): NameMatch<CatalogHut>[] {
  const s = get();
  return matchHutNames(names, s.huts, s.cores);
}
