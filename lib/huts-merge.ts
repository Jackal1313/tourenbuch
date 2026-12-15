/**
 * Huettenkatalog zusammenfuehren: Hutres-Export (hut-reservation.org, Huetten-Holiday, CAA)
 * plus OSM-Ergaenzung. Rein (keine DB, kein server-only); genutzt von `scripts/build-huts.ts`,
 * `lib/huts.ts` (Namensabgleich) und den Tests. Format des Exports: `docs/hutres-export.md`.
 */
import KDBush from "kdbush";
import { around, distance } from "geokdbush";
import {
  bookingFor,
  selfCateringFromCategory,
  type BookingKind,
  type CatalogHut,
} from "./hut-utils";
import type { HutRef } from "./types";

// ---------------------------------------------------------------------------
// Namen vergleichen
// ---------------------------------------------------------------------------

/** Kleinbuchstaben, ohne Akzente; ae/oe/ue -> a/o/u; Nicht-Alphanumerisches -> Leerzeichen. */
export function foldName(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/([aou])e/g, "$1");
}

const GENERIC_TOKENS = new Set([
  "hutte", "haus", "berghaus", "berghutte", "schutzhutte", "alpenvereinshutte", "unterkunftshaus", "winterraum", "biwak",
  "notraum", "winterhaus", "notunterkunft", "schutzraum", "unterstand", "bergrettungshutte", "refuge", "rifugio", "rif", "rifugio", "cabane", "capanna", "bivacco", "bivouac", "hut", "cabana", "koca", "dom", "chata", "planinska",
  "sac", "dav", "oav", "oeav", "sektion", "alpenverein", "cai", "cas", "caf", "club", "alpino", "alpin",
  "der", "die", "das", "am", "im", "auf", "an", "zur", "zum", "von", "des", "di", "del", "della", "de", "du", "la", "le", "al", "dei", "delle", "et", "und",
]);
const SUFFIXES = ["schutzhutte", "berghutte", "hutte", "haus", "biwak"];

/** Kernname einer Huette: ohne Allerweltswoerter ("Huette", "Haus", "Refuge" ...) und ohne solche Endungen. */
export function nameKey(name: string): string {
  const tokens = foldName(name).split(" ").filter(Boolean);
  const out: string[] = [];
  for (let t of tokens) {
    if (GENERIC_TOKENS.has(t)) continue;
    for (const suf of SUFFIXES) {
      if (t.endsWith(suf) && t.length >= suf.length + 3) {
        t = t.slice(0, -suf.length);
        break;
      }
    }
    out.push(t);
  }
  return out.join("");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Zweisprachige/ergaenzte Namen aufteilen: "A - Rifugio B", "A (Rif. B)", "A/B" -> [Voller Name, A, B]. */
export function nameVariants(name: string): string[] {
  const parts = name
    .split(/\s+[-\u2013]\s+|\/|[()]/)
    .map((p) => p.trim())
    .filter(Boolean);
  return [...new Set([name, ...parts])];
}

function similarKeys(ka: string, kb: string): boolean {
  if (!ka || !kb) return false;
  if (ka === kb) return true;
  const [short, long] = ka.length <= kb.length ? [ka, kb] : [kb, ka];
  if (short.length >= 4 && long.includes(short)) return true;
  if (short.length >= 5 && 1 - levenshtein(ka, kb) / Math.max(ka.length, kb.length) >= 0.8) return true;
  return false;
}

/** Aehnlicher Name: gleicher Kern, Teilstring (ab 4 Zeichen) oder kleine Schreibabweichung; auch bei zweisprachigen Namen. */
export function similarNames(a: string, b: string): boolean {
  const kbs = nameVariants(b).map(nameKey);
  return nameVariants(a).some((x) => {
    const ka = nameKey(x);
    return kbs.some((kb) => similarKeys(ka, kb));
  });
}

// ---------------------------------------------------------------------------
// Hutres-Export einlesen
// ---------------------------------------------------------------------------

export const HUTRES_SOURCES = ["hut-reservation", "huetten-holiday", "caa"] as const;
export type HutresSource = (typeof HUTRES_SOURCES)[number];

export interface HutresExportHut {
  /** Vereinheitlichte ID wie in `v_all_huts` (hut-reservation: id, Huetten-Holiday: id+10000, CAA: id+20000). */
  id: number;
  source: HutresSource;
  name: string;
  country?: string;
  lat?: number;
  lon?: number;
  ele?: number;
  beds?: number;
  club?: string;
  mountainRange?: string;
  category?: string;
  tenantCode?: string;
  slug?: string;
  emailInquiry?: boolean;
  email?: string;
  phone?: string;
  website?: string;
  warden?: string;
  /** Nur CAA: ID der hut-reservation-Huette, zu der der Eintrag gehoert (`caa_huts.ohrsHutId`). */
  linkedHutId?: number;
  /** Optional explizit; ueberschreibt die Ableitung aus `category`. */
  selfCatering?: boolean;
}

const str = (v: unknown): string | undefined => {
  if (typeof v !== "string" && typeof v !== "number") return undefined;
  const s = String(v).trim();
  return s && s !== "-" ? s : undefined;
};
const num = (v: unknown): number | undefined => {
  if (v == null || v === "") return undefined;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", ".").replace(/[^\d.+-]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};
const pick = (o: Record<string, unknown>, ...keys: string[]): unknown => {
  for (const k of keys) if (o[k] != null && o[k] !== "") return o[k];
  return undefined;
};

function normalizeSource(v: unknown): HutresSource | null {
  const s = String(v ?? "").toLowerCase();
  if (s === "hut-reservation" || s === "hr") return "hut-reservation";
  if (s === "huetten-holiday" || s === "hh" || s === "hütten-holiday") return "huetten-holiday";
  if (s === "caa") return "caa";
  return null;
}

/** `"46.3036, 7.4617"`, `"46.9/8.69"`, `"46.5 / 8.05"` -> [lat, lon]. */
function parseCoordinates(v: unknown): [number, number] | null {
  if (typeof v !== "string") return null;
  const m = v.match(/(-?\d+(?:\.\d+)?)\s*[,;/ ]\s*(-?\d+(?:\.\d+)?)/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

/**
 * Export-JSON (`{ huts: [...] }` oder direkt ein Array) in `HutresExportHut[]` ueberfuehren.
 * Akzeptiert neben den dokumentierten Feldnamen auch die Spaltennamen aus `v_all_huts`/`caa_huts`.
 * Eintraege ohne Name, ID oder bekannte Quelle werden uebersprungen (Warnung).
 */
export function parseHutresExport(json: unknown): { huts: HutresExportHut[]; warnings: string[] } {
  const list = Array.isArray(json) ? json : (json as { huts?: unknown })?.huts;
  if (!Array.isArray(list)) throw new Error('Hutres-Export: erwartet ein Array oder ein Objekt mit dem Feld "huts".');
  const warnings: string[] = [];
  const huts: HutresExportHut[] = [];
  list.forEach((raw, i) => {
    if (!raw || typeof raw !== "object") return warnings.push(`Eintrag ${i}: kein Objekt`), undefined;
    const o = raw as Record<string, unknown>;
    const source = normalizeSource(o.source);
    const id = num(o.id);
    const name = str(pick(o, "name", "hutName", "hutname"));
    if (!source || id == null || !Number.isInteger(id) || !name) {
      warnings.push(`Eintrag ${i}: Quelle, ID oder Name fehlt`);
      return;
    }
    let lat = num(pick(o, "lat"));
    let lon = num(pick(o, "lon", "lng"));
    if (lat == null || lon == null) {
      const c = parseCoordinates(o.coordinates);
      if (c) [lat, lon] = c;
    }
    const h: HutresExportHut = { id, source, name };
    const set = <K extends keyof HutresExportHut>(k: K, v: HutresExportHut[K] | undefined) => {
      if (v !== undefined) h[k] = v;
    };
    set("country", str(pick(o, "country", "hutCountry", "hutcountry")));
    // Vertauschte Koordinaten (lat/lon) korrigieren; Punkte weit ausserhalb der Alpen verwerfen.
    if (lat != null && lon != null && !inAlps(lat, lon) && inAlps(lon, lat)) [lat, lon] = [lon, lat];
    if (lat != null && lon != null && !inAlps(lat, lon)) {
      warnings.push(`Eintrag ${i} (${name}): Koordinaten ausserhalb der Alpen, verworfen`);
      lat = lon = undefined;
    }
    if (lat != null && lon != null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && (lat !== 0 || lon !== 0)) {
      h.lat = lat;
      h.lon = lon;
    }
    set("ele", num(pick(o, "ele", "altitude")));
    set("beds", num(pick(o, "beds", "totalBeds", "totalBedsInfo")));
    set("club", str(pick(o, "club", "verein", "verein_name")));
    set("mountainRange", str(pick(o, "mountainRange", "regionName", "gruppe")));
    set("category", str(pick(o, "category", "kategorie")));
    set("tenantCode", str(pick(o, "tenantCode", "tenantcode")));
    set("slug", str(pick(o, "slug", "hutSlug")));
    const inquiry = pick(o, "emailInquiry", "emailinquiry");
    if (inquiry != null) h.emailInquiry = inquiry === true || inquiry === 1 || inquiry === "1" || inquiry === "true";
    set("email", str(pick(o, "email")));
    set("phone", str(pick(o, "phone", "telefon")));
    set("website", str(pick(o, "website", "hutWebsite", "homepage")));
    set("warden", str(pick(o, "warden", "huettenwirtName", "huettenwirtname")));
    set("linkedHutId", num(pick(o, "linkedHutId", "ohrsHutId", "ohrshutid")));
    if (typeof o.selfCatering === "boolean") h.selfCatering = o.selfCatering;
    huts.push(h);
  });
  return { huts, warnings };
}

// ---------------------------------------------------------------------------
// OSM-Rohdaten (data/huts-osm.json.gz)
// ---------------------------------------------------------------------------

export interface OsmRaw {
  i: string;
  n: string;
  k: "a" | "w";
  e: number | null;
  la: number;
  lo: number;
  o?: string;
  u?: string;
  p?: string;
  m?: string;
  c?: string;
  wr?: string;
  wc?: string;
  sc?: string;
  ac?: string;
}

export const OSM_DROP_DISTANCE_M = 300;
/** OSM-Huetten ohne aussagekraeftigen Namen ("Biwak", "Notraum") nahe einer Hutres-Huette gelten als Dublette. */
const OSM_UNNAMED_DROP_M = 60;
/** Praktisch am selben Ort: Dublette, auch wenn die Namen (z. B. in anderer Sprache) nicht zusammenpassen. */
const OSM_SAME_SPOT_M = 25;
/** Hoechstabstand, aus dem eine OSM-Huette das Gebirge der naechsten Hutres-Huette erbt. */
export const RANGE_INHERIT_MAX_KM = 60;

export interface MergeOptions {
  /** Huettenwirt-Namen uebernehmen (Standard: nein, personenbezogen). */
  includeWarden?: boolean;
}

export interface MergeStats {
  hutres: number;
  hutresBySource: Record<string, number>;
  caaMerged: number;
  caaWithoutCoords: number;
  osmTotal: number;
  osmDropped: number;
  osmKept: number;
  osmRangeInherited: number;
  total: number;
}

function toHr(e: HutresExportHut): CatalogHut | null {
  if (e.lat == null || e.lon == null) return null;
  const src = e.source === "hut-reservation" ? "hr" : e.source === "huetten-holiday" ? "hh" : "caa";
  const selfCatering = e.selfCatering ?? (src === "caa" ? selfCateringFromCategory(e.category) : false);
  const h: CatalogHut = {
    ref: `hutres:${e.id}` as HutRef,
    src,
    name: e.name,
    lat: e.lat,
    lon: e.lon,
    ele: e.ele != null ? Math.round(e.ele) : null,
    beds: e.beds != null ? Math.round(e.beds) : null,
    selfCatering,
    booking: bookingFor(src, { emailInquiry: e.emailInquiry }),
  };
  if (e.country) h.country = e.country;
  if (e.club) h.club = e.club;
  if (e.mountainRange) h.range = e.mountainRange;
  if (e.category) h.category = e.category;
  if (e.tenantCode && src === "hr") h.tenantCode = e.tenantCode;
  if (e.slug && src === "hh") h.slug = e.slug;
  if (e.email) h.email = e.email;
  if (e.phone) h.phone = e.phone;
  if (e.website) h.website = e.website;
  if (e.warden) h.warden = e.warden;
  return h;
}

/** Luecken von `primary` mit Angaben aus `extra` fuellen (CAA-Daten in eine hut-reservation-Huette). */
function fillGaps(primary: CatalogHut, extra: CatalogHut): void {
  const keys = ["club", "range", "category", "email", "phone", "website", "warden", "country"] as const;
  for (const k of keys) if (!primary[k] && extra[k]) primary[k] = extra[k];
  if (primary.ele == null && extra.ele != null) primary.ele = extra.ele;
  if (primary.beds == null && extra.beds != null) primary.beds = extra.beds;
  // Kategorie aus CAA praezisiert Selbstversorger, solange die Quelle selbst nichts Besseres weiss
  const fromCat = selfCateringFromCategory(extra.category);
  if (fromCat != null && (primary.src === "caa" || primary.selfCatering === false)) primary.selfCatering = fromCat;
  if (extra.winterRoom && !primary.winterRoom) primary.winterRoom = true;
}

function buildIndex(items: { lat: number; lon: number }[]): KDBush {
  const idx = new KDBush(items.length);
  for (const it of items) idx.add(it.lon, it.lat);
  idx.finish();
  return idx;
}

function nearby<T extends { lat: number; lon: number }>(items: T[], index: KDBush, lat: number, lon: number, maxM: number): { item: T; distM: number }[] {
  return around(index, lon, lat, Infinity, maxM / 1000)
    .map((i) => ({ item: items[i]!, distM: distance(lon, lat, items[i]!.lon, items[i]!.lat) * 1000 }))
    .sort((a, b) => a.distM - b.distM);
}

function osmToCatalog(r: OsmRaw): CatalogHut {
  const cap = r.c ? parseInt(r.c, 10) : NaN;
  const h: CatalogHut = {
    ref: `osm:${r.i}` as HutRef,
    src: "osm",
    name: r.n,
    lat: r.la,
    lon: r.lo,
    ele: r.e,
    beds: Number.isFinite(cap) && cap > 0 && cap < 2000 ? cap : null,
    selfCatering: r.sc === "yes" ? true : r.sc === "no" ? false : r.k === "w" ? true : null,
    booking: "direct",
  };
  if (r.o) h.club = r.o;
  if (r.u) h.website = r.u;
  if (r.p) h.phone = r.p;
  if (r.m) h.email = r.m;
  if (r.wr === "yes" || r.wc) h.winterRoom = true;
  if (r.k === "w") h.category = "Biwak / Schutzraum";
  return h;
}

/**
 * Katalog bauen.
 * 1. hut-reservation + Huetten-Holiday = Basis; CAA-Eintraege mit `linkedHutId` bzw. gleichem Namen
 *    im Umkreis von 300 m fliessen als Kontakt/Kategorie/Verein/Gebirge in diese Huette, restliche
 *    CAA-Eintraege mit Koordinaten bleiben eigene Huetten.
 * 2. OSM-Huetten werden verworfen, wenn eine Hutres-Huette mit aehnlichem Namen <= 300 m entfernt liegt;
 *    uebrige uebernehmen das Gebirge der naechsten Hutres-Huette (<= 60 km).
 */
/** Grobe Alpen-Bounding-Box (mit Rand). Katalog ist auf die Alpen begrenzt. */
export function inAlps(lat: number, lon: number): boolean {
  return lat >= 43.5 && lat <= 48.5 && lon >= 5.0 && lon <= 17.7;
}

export function mergeHuts(hutres: HutresExportHut[], osm: OsmRaw[], opts: MergeOptions = {}): { huts: CatalogHut[]; stats: MergeStats } {
  const stats: MergeStats = {
    hutres: 0,
    hutresBySource: {},
    caaMerged: 0,
    caaWithoutCoords: 0,
    osmTotal: osm.length,
    osmDropped: 0,
    osmKept: 0,
    osmRangeInherited: 0,
    total: 0,
  };

  const sorted = [...hutres].sort((a, b) => a.id - b.id);
  const base: CatalogHut[] = [];
  const byId = new Map<number, CatalogHut>();
  for (const e of sorted.filter((x) => x.source !== "caa")) {
    const h = toHr(e);
    if (!h) continue;
    base.push(h);
    byId.set(e.id, h);
  }
  const baseIndex = buildIndex(base);
  const standalone: CatalogHut[] = [];
  for (const e of sorted.filter((x) => x.source === "caa")) {
    const caa = toHr(e);
    if (!caa) {
      stats.caaWithoutCoords++;
      // ohne Koordinaten nur nutzbar, wenn die Zuordnung zu einer hut-reservation-Huette bekannt ist
      const target = e.linkedHutId != null ? byId.get(e.linkedHutId) : undefined;
      if (target) {
        fillGaps(target, {
          ref: `hutres:${e.id}` as HutRef, src: "caa", name: e.name, lat: target.lat, lon: target.lon, ele: e.ele ?? null, beds: null,
          selfCatering: selfCateringFromCategory(e.category), booking: "direct",
          ...(e.category ? { category: e.category } : {}), ...(e.club ? { club: e.club } : {}), ...(e.mountainRange ? { range: e.mountainRange } : {}),
          ...(e.email ? { email: e.email } : {}), ...(e.phone ? { phone: e.phone } : {}), ...(e.website ? { website: e.website } : {}),
          ...(e.warden ? { warden: e.warden } : {}),
        });
        stats.caaMerged++;
      }
      continue;
    }
    let target = e.linkedHutId != null ? byId.get(e.linkedHutId) : undefined;
    if (!target && base.length) {
      target = nearby(base, baseIndex, caa.lat, caa.lon, OSM_DROP_DISTANCE_M).find((c) => similarNames(c.item.name, caa.name))?.item;
    }
    if (target) {
      fillGaps(target, caa);
      stats.caaMerged++;
    } else {
      standalone.push(caa);
    }
  }
  // Selbstversorger fuer HR/HH-Huetten ohne CAA-Zuordnung bleibt false (bewirtschaftet, online buchbar)
  const catalog: CatalogHut[] = [...base, ...standalone];
  if (!opts.includeWarden) for (const h of catalog) delete h.warden;
  for (const h of catalog) stats.hutresBySource[h.src] = (stats.hutresBySource[h.src] ?? 0) + 1;
  stats.hutres = catalog.length;

  // OSM
  const hutresIndex = buildIndex(catalog);
  const kept: CatalogHut[] = [];
  const osmSorted = [...osm].sort((a, b) => (a.i < b.i ? -1 : a.i > b.i ? 1 : 0));
  const seen = new Set<string>();
  for (const r of osmSorted) {
    if (!inAlps(r.la, r.lo)) continue;
    if (seen.has(r.i)) continue;
    seen.add(r.i);
    if (catalog.length) {
      const near = nearby(catalog, hutresIndex, r.la, r.lo, OSM_DROP_DISTANCE_M);
      const unnamed = !nameKey(r.n);
      if (near.some((c) => c.distM <= OSM_SAME_SPOT_M || similarNames(c.item.name, r.n) || (unnamed && c.distM <= OSM_UNNAMED_DROP_M))) {
        stats.osmDropped++;
        continue;
      }
    }
    kept.push(osmToCatalog(r));
  }
  // Gebirge fuer OSM-only-Huetten von der naechsten Hutres-Huette mit Gebirge
  const withRange = catalog.filter((h) => h.range);
  if (withRange.length) {
    const rangeIndex = buildIndex(withRange);
    for (const h of kept) {
      const ids = around(rangeIndex, h.lon, h.lat, 1, RANGE_INHERIT_MAX_KM);
      if (ids.length) {
        h.range = withRange[ids[0]!]!.range;
        stats.osmRangeInherited++;
      }
    }
  }
  stats.osmKept = kept.length;
  const huts = [...catalog, ...kept];
  stats.total = huts.length;
  return { huts, stats };
}

// ---------------------------------------------------------------------------
// Dateiformat (kompakt)
// ---------------------------------------------------------------------------

export const CATALOG_VERSION = 1;

export interface CatalogFile {
  v: number;
  /** Katalog enthaelt Hutres-Daten (sonst nur OSM). */
  hutres: boolean;
  huts: CatalogRaw[];
}

/** Kurze Schluessel, damit die gzip-Datei klein bleibt. */
export interface CatalogRaw {
  r: string;
  s: CatalogHut["src"];
  n: string;
  la: number;
  lo: number;
  e?: number;
  b?: number;
  c?: string;
  v?: string;
  g?: string;
  k?: string;
  sc?: 0 | 1;
  wr?: 1;
  bk?: BookingKind;
  tc?: string;
  sl?: string;
  m?: string;
  p?: string;
  u?: string;
  w?: string;
}

const round5 = (n: number) => Math.round(n * 1e5) / 1e5;

export function toRaw(h: CatalogHut): CatalogRaw {
  const r: CatalogRaw = { r: h.ref, s: h.src, n: h.name, la: round5(h.lat), lo: round5(h.lon) };
  if (h.ele != null) r.e = h.ele;
  if (h.beds != null) r.b = h.beds;
  if (h.country) r.c = h.country;
  if (h.club) r.v = h.club;
  if (h.range) r.g = h.range;
  if (h.category) r.k = h.category;
  if (h.selfCatering != null) r.sc = h.selfCatering ? 1 : 0;
  if (h.winterRoom) r.wr = 1;
  if (h.booking !== "direct") r.bk = h.booking;
  if (h.tenantCode) r.tc = h.tenantCode;
  if (h.slug) r.sl = h.slug;
  if (h.email) r.m = h.email;
  if (h.phone) r.p = h.phone;
  if (h.website) r.u = h.website;
  if (h.warden) r.w = h.warden;
  return r;
}

export function fromRaw(r: CatalogRaw): CatalogHut {
  const h: CatalogHut = {
    ref: r.r as HutRef,
    src: r.s,
    name: r.n,
    lat: r.la,
    lon: r.lo,
    ele: r.e ?? null,
    beds: r.b ?? null,
    selfCatering: r.sc == null ? null : r.sc === 1,
    booking: r.bk ?? "direct",
  };
  if (r.c) h.country = r.c;
  if (r.v) h.club = r.v;
  if (r.g) h.range = r.g;
  if (r.k) h.category = r.k;
  if (r.wr) h.winterRoom = true;
  if (r.tc) h.tenantCode = r.tc;
  if (r.sl) h.slug = r.sl;
  if (r.m) h.email = r.m;
  if (r.p) h.phone = r.p;
  if (r.u) h.website = r.u;
  if (r.w) h.warden = r.w;
  return h;
}

export function toCatalogFile(huts: CatalogHut[], hasHutres: boolean): CatalogFile {
  return { v: CATALOG_VERSION, hutres: hasHutres, huts: huts.map(toRaw) };
}

// ---------------------------------------------------------------------------
// Namensabgleich (importierte Huettennamen -> Katalog)
// ---------------------------------------------------------------------------

export interface NameMatch<T> {
  name: string;
  hut: T | null;
}

const SRC_PRIORITY: Record<string, number> = { hr: 0, hh: 1, caa: 2, custom: 3, osm: 4 };

/**
 * Importierte Huettennamen auf Katalogeintraege abbilden. Treffer nur, wenn der Kernname
 * eindeutig ist (bei mehreren gleichnamigen Huetten gewinnt die Hutres-Huette, sonst kein Treffer).
 */
export function matchHutNames<T extends { name: string; src: string }>(names: string[], catalog: T[], keys?: string[]): NameMatch<T>[] {
  const catKeys = keys ?? catalog.map((h) => nameKey(h.name));
  const byKey = new Map<string, T[]>();
  catalog.forEach((h, i) => {
    const k = catKeys[i]!;
    if (!k) return;
    byKey.set(k, [...(byKey.get(k) ?? []), h]);
  });
  return names.map((name) => {
    const k = nameKey(name);
    const cands = k ? (byKey.get(k) ?? []) : [];
    if (cands.length === 1) return { name, hut: cands[0]! };
    if (cands.length > 1) {
      const best = Math.min(...cands.map((c) => SRC_PRIORITY[c.src] ?? 9));
      const top = cands.filter((c) => (SRC_PRIORITY[c.src] ?? 9) === best);
      return { name, hut: top.length === 1 ? top[0]! : null };
    }
    return { name, hut: null };
  });
}
