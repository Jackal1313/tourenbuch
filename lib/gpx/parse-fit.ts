import FitParser from 'fit-file-parser';
import { GpxParseError } from './types';
import type { ParsedTrack, TrackPoint } from './types';

type FitRecordLike = {
  position_lat?: number;
  position_long?: number;
  altitude?: number;
  enhanced_altitude?: number;
  timestamp?: unknown;
};

function finite(v: unknown): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined;
}

/** fit-file-parser returns degrees; raw semicircles (|x| > 180) are converted defensively. */
function toDegrees(v: unknown): number | undefined {
  const n = finite(v);
  if (n === undefined) return undefined;
  return Math.abs(n) > 180 ? n * (180 / 2 ** 31) : n;
}

function fitTime(v: unknown): number | undefined {
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.getTime() : undefined;
  if (typeof v === 'string') {
    const t = Date.parse(v);
    return Number.isFinite(t) ? t : undefined;
  }
  if (typeof v === 'number' && Number.isFinite(v)) return v > 1e11 ? v : v * 1000;
  return undefined;
}

/** Parse a binary FIT activity into a single-segment track. */
export function parseFit(buf: ArrayBuffer | Uint8Array): Promise<ParsedTrack> {
  // Copy into a fresh ArrayBuffer: a Uint8Array may be a view into a larger (or shared) buffer.
  const src = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const copy = new Uint8Array(src.byteLength);
  copy.set(src);

  const parser = new FitParser({
    force: true,
    speedUnit: 'km/h',
    lengthUnit: 'm',
    temperatureUnit: 'celsius',
    mode: 'list',
  });

  return new Promise<ParsedTrack>((resolve, reject) => {
    parser.parse(copy.buffer, (error, data) => {
      if (error) {
        reject(new GpxParseError(`FIT-Datei konnte nicht gelesen werden: ${String(error)}`));
        return;
      }
      const points: TrackPoint[] = [];
      for (const r of (data?.records ?? []) as FitRecordLike[]) {
        const lat = toDegrees(r.position_lat);
        const lon = toDegrees(r.position_long);
        if (lat === undefined || lon === undefined) continue;
        if (Math.abs(lat) > 90 || Math.abs(lon) > 180) continue;
        const p: TrackPoint = { lat, lon };
        const ele = finite(r.enhanced_altitude) ?? finite(r.altitude);
        if (ele !== undefined) p.ele = ele;
        const t = fitTime(r.timestamp);
        if (t !== undefined) p.time = t;
        points.push(p);
      }
      if (points.length === 0) {
        reject(new GpxParseError('Keine Positionsdaten in der FIT-Datei gefunden'));
        return;
      }
      const result: ParsedTrack = { points, segments: [points] };
      const t0 = points.find((p) => p.time !== undefined)?.time;
      if (t0 !== undefined) result.time = t0;
      resolve(result);
    });
  });
}
