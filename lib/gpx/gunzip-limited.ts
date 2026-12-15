import { Gunzip } from 'fflate';

/** Obergrenze fuer entpackte Trackdateien (GPX/FIT), Schutz vor gzip-Bomben. */
export const MAX_UNZIPPED_TRACK_BYTES = 50 * 1024 * 1024;

/** Eingabe wird in kleinen Stuecken entpackt, damit ein einzelner Schritt nicht beliebig gross wird. */
const INPUT_CHUNK = 16 * 1024;

export class GunzipLimitError extends Error {
  constructor(readonly maxBytes: number) {
    super(`Entpackte Datei ist größer als ${Math.round(maxBytes / 1024 / 1024)} MB.`);
    this.name = 'GunzipLimitError';
  }
}

/**
 * gzip entpacken mit harter Obergrenze fuer die Ausgabe (laeuft auch im Browser).
 * Wirft `GunzipLimitError`, sobald mehr als `maxBytes` entstehen wuerden, sonst die
 * fflate-Fehler bei kaputten Daten.
 */
export function gunzipLimited(data: Uint8Array, maxBytes: number = MAX_UNZIPPED_TRACK_BYTES): Uint8Array<ArrayBuffer> {
  // Schnelle Vorabpruefung: ISIZE (letzte 4 Bytes, Laenge mod 2^32) eines einzelnen Members.
  // Nur ein Hinweis (mehrere Members/Manipulation moeglich), die eigentliche Grenze zaehlt unten.
  if (data.length >= 18) {
    const n = data.length;
    const isize = (data[n - 4]! | (data[n - 3]! << 8) | (data[n - 2]! << 16) | (data[n - 1]! << 24)) >>> 0;
    if (isize > maxBytes) throw new GunzipLimitError(maxBytes);
  }

  const parts: Uint8Array[] = [];
  let total = 0;
  let ended = false;
  const gz = new Gunzip((chunk, final) => {
    total += chunk.length;
    if (total > maxBytes) throw new GunzipLimitError(maxBytes);
    parts.push(chunk);
    if (final) ended = true;
  });
  if (data.length < 18 || data[0] !== 0x1f || data[1] !== 0x8b) throw new Error('keine GZIP-Daten');
  for (let i = 0; i < data.length; i += INPUT_CHUNK) {
    const end = Math.min(i + INPUT_CHUNK, data.length);
    gz.push(data.subarray(i, end), end === data.length);
  }
  if (!ended) throw new Error('unvollständige GZIP-Daten');

  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}
