import { strFromU8 } from 'fflate';
import { gunzipLimited } from './gunzip-limited';
import { parseFit } from './parse-fit';
import { parseGpx } from './parse-gpx';
import { GpxParseError } from './types';
import type { ParsedTrack } from './types';

/** Dispatch by extension: .gpx, .fit, .gpx.gz, .fit.gz (case-insensitive). */
export async function parseTrackFile(name: string, data: ArrayBuffer): Promise<ParsedTrack> {
  let lower = name.toLowerCase();
  let bytes = new Uint8Array(data);

  if (lower.endsWith('.gz')) {
    try {
      bytes = gunzipLimited(bytes);
    } catch (e) {
      throw new GpxParseError(`GZIP-Datei konnte nicht entpackt werden: ${(e as Error).message}`);
    }
    lower = lower.slice(0, -3);
  }

  if (lower.endsWith('.gpx')) return parseGpx(strFromU8(bytes));
  if (lower.endsWith('.fit')) return parseFit(bytes);
  throw new GpxParseError(`Nicht unterstütztes Dateiformat: ${name}`);
}
