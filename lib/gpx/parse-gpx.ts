import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { GpxParseError } from './types';
import type { ParsedTrack, TrackPoint } from './types';

type Node = Record<string, unknown>;

const ARRAY_TAGS = new Set(['trk', 'trkseg', 'trkpt', 'rte', 'rtept', 'wpt']);

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  removeNSPrefix: true,
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (name) => ARRAY_TAGS.has(name),
});

function isNode(v: unknown): v is Node {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asArray(v: unknown): Node[] {
  return Array.isArray(v) ? v.filter(isNode) : [];
}

/** Text of a child element, undefined if missing/empty. */
function textOf(node: Node | undefined, tag: string): string | undefined {
  if (!node) return undefined;
  let v: unknown = node[tag];
  if (Array.isArray(v)) v = v[0];
  if (isNode(v)) v = v['#text'];
  if (typeof v !== 'string') return undefined;
  const t = v.trim();
  return t === '' ? undefined : t;
}

function readPoint(n: Node): TrackPoint | undefined {
  const rawLat = n['@_lat'];
  const rawLon = n['@_lon'];
  if (typeof rawLat !== 'string' || typeof rawLon !== 'string') return undefined;
  const lat = Number(rawLat);
  const lon = Number(rawLon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return undefined;
  const p: TrackPoint = { lat, lon };
  const eleText = textOf(n, 'ele');
  if (eleText !== undefined) {
    const ele = Number(eleText);
    if (Number.isFinite(ele)) p.ele = ele;
  }
  const timeText = textOf(n, 'time');
  if (timeText !== undefined) {
    const t = Date.parse(timeText);
    if (Number.isFinite(t)) p.time = t;
  }
  return p;
}

function readPoints(list: Node[]): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (const n of list) {
    const p = readPoint(n);
    if (p) out.push(p);
  }
  return out;
}

/**
 * Parse a GPX document. All trk/trkseg are merged (segments kept in `segments`);
 * without any track points rte/rtept are used, then bare wpt (needs >= 2).
 */
export function parseGpx(xml: string): ParsedTrack {
  const text = xml.charCodeAt(0) === 0xfeff ? xml.slice(1) : xml;
  const valid = XMLValidator.validate(text);
  if (valid !== true) throw new GpxParseError(`Datei ist kein gültiges XML: ${valid.err.msg}`);

  let doc: Node;
  try {
    doc = parser.parse(text) as Node;
  } catch (e) {
    throw new GpxParseError(`XML konnte nicht gelesen werden: ${(e as Error).message}`);
  }
  const root = doc['gpx'];
  if (!isNode(root)) throw new GpxParseError('Wurzelelement <gpx> fehlt');

  const trks = asArray(root['trk']);
  const rtes = asArray(root['rte']);

  const segments: TrackPoint[][] = [];
  for (const trk of trks) {
    for (const seg of asArray(trk['trkseg'])) {
      const pts = readPoints(asArray(seg['trkpt']));
      if (pts.length > 0) segments.push(pts);
    }
  }
  if (segments.length === 0) {
    for (const rte of rtes) {
      const pts = readPoints(asArray(rte['rtept']));
      if (pts.length > 0) segments.push(pts);
    }
  }
  if (segments.length === 0) {
    const pts = readPoints(asArray(root['wpt']));
    if (pts.length > 1) segments.push(pts);
  }
  if (segments.length === 0) throw new GpxParseError('Keine Track-, Routen- oder Wegpunkte gefunden');

  const points = segments.flat();
  const meta = isNode(root['metadata']) ? root['metadata'] : undefined;
  const first = trks[0] ?? rtes[0];

  const result: ParsedTrack = { points, segments };
  const name = textOf(meta, 'name') ?? textOf(first, 'name');
  if (name !== undefined) result.name = name;
  const description = textOf(meta, 'desc') ?? textOf(first, 'desc');
  if (description !== undefined) result.description = description;
  const metaTime = textOf(meta, 'time');
  let time = metaTime === undefined ? undefined : Date.parse(metaTime);
  if (time === undefined || !Number.isFinite(time)) time = points.find((p) => p.time !== undefined)?.time;
  if (time !== undefined) result.time = time;
  return result;
}
