/**
 * PostGIS-Spaltentypen fuer Drizzle (nur Standard-PostGIS, portabel).
 *
 * - Schreiben: EWKT-Text (`SRID=4326;LINESTRING(lon lat, ...)`), den PostGIS fuer
 *   `geography` direkt akzeptiert.
 * - Lesen: PostgreSQL liefert `geography` als Hex-EWKB; `parseEwkbHex` dekodiert
 *   Point und LineString (2D, Z/M-Werte werden verworfen).
 *
 * Koordinaten immer als [lon, lat] (GeoJSON-Reihenfolge), siehe `LngLat`.
 * Diese Datei hat keine Server-Abhaengigkeiten und ist unit-getestet.
 */
import { customType } from "drizzle-orm/pg-core";
import type { LngLat } from "../types";

const SRID = 4326;

function fmt(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`Ungueltige Koordinate: ${n}`);
  // 7 Nachkommastellen ~ 1 cm, haelt den Text kompakt
  return String(Math.round(n * 1e7) / 1e7);
}

export function pointToEwkt([lon, lat]: LngLat): string {
  return `SRID=${SRID};POINT(${fmt(lon)} ${fmt(lat)})`;
}

export function lineStringToEwkt(coords: readonly LngLat[]): string {
  if (coords.length < 2) throw new Error("LineString braucht mindestens 2 Punkte");
  return `SRID=${SRID};LINESTRING(${coords.map(([lon, lat]) => `${fmt(lon)} ${fmt(lat)}`).join(",")})`;
}

const WKB_POINT = 1;
const WKB_LINESTRING = 2;
const EWKB_Z = 0x80000000;
const EWKB_M = 0x40000000;
const EWKB_SRID = 0x20000000;

export type ParsedGeometry =
  | { type: "Point"; coordinates: LngLat }
  | { type: "LineString"; coordinates: LngLat[] };

/** Dekodiert Hex-(E)WKB fuer Point und LineString. */
export function parseEwkbHex(hex: string): ParsedGeometry {
  const buf = Buffer.from(hex, "hex");
  let offset = 0;
  const little = buf.readUInt8(offset) === 1;
  offset += 1;
  const readU32 = () => {
    const v = little ? buf.readUInt32LE(offset) : buf.readUInt32BE(offset);
    offset += 4;
    return v;
  };
  const readF64 = () => {
    const v = little ? buf.readDoubleLE(offset) : buf.readDoubleBE(offset);
    offset += 8;
    return v;
  };

  let typeInt = readU32();
  let hasZ = (typeInt & EWKB_Z) !== 0;
  let hasM = (typeInt & EWKB_M) !== 0;
  if (typeInt & EWKB_SRID) readU32(); // SRID ueberspringen
  typeInt &= 0x0fffffff;
  // ISO-WKB-Varianten (1001 = PointZ, 2002 = LineStringM, 3002 = ZM ...)
  if (typeInt >= 1000) {
    const dim = Math.floor(typeInt / 1000);
    typeInt %= 1000;
    hasZ = hasZ || dim === 1 || dim === 3;
    hasM = hasM || dim === 2 || dim === 3;
  }
  const extra = (hasZ ? 1 : 0) + (hasM ? 1 : 0);
  const readCoord = (): LngLat => {
    const x = readF64();
    const y = readF64();
    for (let i = 0; i < extra; i++) readF64();
    return [x, y];
  };

  if (typeInt === WKB_POINT) return { type: "Point", coordinates: readCoord() };
  if (typeInt === WKB_LINESTRING) {
    const n = readU32();
    const coords: LngLat[] = [];
    for (let i = 0; i < n; i++) coords.push(readCoord());
    return { type: "LineString", coordinates: coords };
  }
  throw new Error(`Nicht unterstuetzter WKB-Geometrietyp ${typeInt}`);
}

/** `geography(Point,4326)` als [lon, lat]. */
export const geographyPoint = customType<{ data: LngLat; driverData: string }>({
  dataType() {
    return "geography(Point,4326)";
  },
  toDriver(value) {
    return pointToEwkt(value);
  },
  fromDriver(value) {
    const g = parseEwkbHex(value);
    if (g.type !== "Point") throw new Error(`Erwartet Point, erhalten ${g.type}`);
    return g.coordinates;
  },
});

/** `geography(LineString,4326)` als Liste von [lon, lat]. Vereinfachten Track speichern (~10 m). */
export const geographyLineString = customType<{ data: LngLat[]; driverData: string }>({
  dataType() {
    return "geography(LineString,4326)";
  },
  toDriver(value) {
    return lineStringToEwkt(value);
  },
  fromDriver(value) {
    const g = parseEwkbHex(value);
    if (g.type !== "LineString") throw new Error(`Erwartet LineString, erhalten ${g.type}`);
    return g.coordinates;
  },
});
