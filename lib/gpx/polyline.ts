import type { TrackPoint } from './types';

/** Decode a Google encoded polyline (Strava summary_polyline uses precision 5). */
export function decodePolyline(str: string, precision = 5): TrackPoint[] {
  const factor = 10 ** precision;
  const out: TrackPoint[] = [];
  let index = 0;
  let lat = 0;
  let lon = 0;

  const next = (): number => {
    let result = 0;
    let shift = 0;
    let b: number;
    do {
      if (index >= str.length) throw new Error('Ungültige Polyline (abgeschnitten)');
      b = str.charCodeAt(index++) - 63;
      result += (b & 0x1f) * 2 ** shift;
      shift += 5;
    } while (b >= 0x20);
    return result % 2 === 1 ? -(result + 1) / 2 : result / 2;
  };

  while (index < str.length) {
    lat += next();
    lon += next();
    out.push({ lat: lat / factor, lon: lon / factor });
  }
  return out;
}

/** Encode lat/lon of the points as a Google polyline (elevation/time are dropped). */
export function encodePolyline(points: TrackPoint[], precision = 5): string {
  const factor = 10 ** precision;
  let prevLat = 0;
  let prevLon = 0;
  let out = '';

  const push = (value: number): void => {
    let v = value < 0 ? -value * 2 - 1 : value * 2;
    while (v >= 0x20) {
      out += String.fromCharCode(((v % 32) | 0x20) + 63);
      v = Math.floor(v / 32);
    }
    out += String.fromCharCode(v + 63);
  };

  for (const p of points) {
    const lat = Math.round(p.lat * factor);
    const lon = Math.round(p.lon * factor);
    push(lat - prevLat);
    push(lon - prevLon);
    prevLat = lat;
    prevLon = lon;
  }
  return out;
}
