import type { TrackPoint } from './types';

const num = (v: number): string => String(Number(v.toFixed(7)));

/**
 * `LINESTRING(lon lat, ...)` for PostGIS (use with ST_GeomFromText(wkt, 4326)).
 * 2D only. Needs at least 2 points, otherwise the geometry would be invalid.
 */
export function toWktLineString(points: TrackPoint[]): string {
  if (points.length < 2) throw new Error('LINESTRING braucht mindestens 2 Punkte');
  return `LINESTRING(${points.map((p) => `${num(p.lon)} ${num(p.lat)}`).join(', ')})`;
}

function esc(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** GPX 1.1 export with one track and one segment. */
export function toGpx(points: TrackPoint[], opts: { name?: string; description?: string } = {}): string {
  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="Tourenbuch" xmlns="http://www.topografix.com/GPX/1/1">',
  ];
  const t0 = points.find((p) => p.time !== undefined)?.time;
  if (opts.name !== undefined || opts.description !== undefined || t0 !== undefined) {
    lines.push('  <metadata>');
    if (opts.name !== undefined) lines.push(`    <name>${esc(opts.name)}</name>`);
    if (opts.description !== undefined) lines.push(`    <desc>${esc(opts.description)}</desc>`);
    if (t0 !== undefined) lines.push(`    <time>${new Date(t0).toISOString()}</time>`);
    lines.push('  </metadata>');
  }
  lines.push('  <trk>');
  if (opts.name !== undefined) lines.push(`    <name>${esc(opts.name)}</name>`);
  lines.push('    <trkseg>');
  for (const p of points) {
    const inner: string[] = [];
    if (p.ele !== undefined) inner.push(`<ele>${Number(p.ele.toFixed(2))}</ele>`);
    if (p.time !== undefined) inner.push(`<time>${new Date(p.time).toISOString()}</time>`);
    const head = `      <trkpt lat="${num(p.lat)}" lon="${num(p.lon)}"`;
    lines.push(inner.length ? `${head}>${inner.join('')}</trkpt>` : `${head}/>`);
  }
  lines.push('    </trkseg>', '  </trk>', '</gpx>', '');
  return lines.join('\n');
}
