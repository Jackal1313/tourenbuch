import { gzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import {
  GpxParseError,
  bbox,
  computeStats,
  decodePolyline,
  elevationProfile,
  encodePolyline,
  parseFit,
  parseGpx,
  parseTrackFile,
  simplifyTrack,
  toGpx,
  toWktLineString,
} from '../../lib/gpx';
import type { TrackPoint } from '../../lib/gpx';
import { fixtureBuf, fixtureText, makeFit, toArrayBuffer } from './gpx-helpers';

/**
 * Reference values: output of the ORIGINAL viewer's computeStats (gpx-track-viewer/src/stats.ts,
 * default options: 3 m elevation hysteresis, 0.5 m/s moving threshold) on the same samples,
 * points read with the original parse-worker scanTracks. Distances in m, durations in ms there.
 */
const REF = {
  alpine: { points: 900, distance: 13482.744239697737, ascent: 895.7, descent: 710.6, min: 700, max: 1595.7, durationS: 5394, movingS: 5394, start: 1778571000000 },
  // Two tracks; the original computes each separately, we merge them as two segments.
  loopA: { points: 400, distance: 13398.09137949681, ascent: 176.9, descent: 121.0, min: 457.1, max: 581.1, durationS: 2394 },
  loopB: { points: 400, distance: 13394.506647089122, ascent: 76.7, descent: 177.5, min: 415, max: 595, durationS: 2394 },
  bare: { points: 250, distance: 9720.518204545126 },
};

describe('parseGpx', () => {
  it('parses alpine-climb', () => {
    const t = parseGpx(fixtureText('alpine-climb.gpx'));
    expect(t.points).toHaveLength(REF.alpine.points);
    expect(t.segments).toHaveLength(1);
    expect(t.name).toBe('Alpine climb');
    expect(t.time).toBe(REF.alpine.start);
    expect(t.points[0]).toMatchObject({ lat: expect.any(Number), lon: expect.any(Number), ele: 700 });
  });

  it('merges multiple tracks', () => {
    const t = parseGpx(fixtureText('two-tracks.gpx'));
    expect(t.segments.map((s) => s.length)).toEqual([400, 400]);
    expect(t.points).toHaveLength(800);
  });

  it('handles points without ele/time', () => {
    const t = parseGpx(fixtureText('no-metadata.gpx'));
    expect(t.points).toHaveLength(REF.bare.points);
    expect(t.points.every((p) => p.ele === undefined && p.time === undefined)).toBe(true);
    expect(t.time).toBeUndefined();
  });

  it('falls back to rte/rtept and reads metadata', () => {
    const xml = `<?xml version="1.0"?><gpx version="1.1" xmlns="http://www.topografix.com/GPX/1/1">
      <metadata><name>Route A &amp; B</name><desc>Test</desc><time>2025-06-01T08:00:00Z</time></metadata>
      <rte><rtept lat="47.0" lon="11.0"><ele>1000</ele></rtept><rtept lat="47.1" lon="11.1"/></rte></gpx>`;
    const t = parseGpx(xml);
    expect(t.points).toHaveLength(2);
    expect(t.name).toBe('Route A & B');
    expect(t.description).toBe('Test');
    expect(t.time).toBe(Date.parse('2025-06-01T08:00:00Z'));
  });

  it('rejects invalid input', () => {
    expect(() => parseGpx('<gpx><trk>')).toThrow(GpxParseError);
    expect(() => parseGpx('<kml/>')).toThrow(GpxParseError);
    expect(() => parseGpx('<gpx version="1.1"></gpx>')).toThrow(GpxParseError);
  });
});

describe('computeStats vs original app', () => {
  it('alpine-climb', () => {
    const s = computeStats(parseGpx(fixtureText('alpine-climb.gpx')).points);
    expect(s.pointCount).toBe(REF.alpine.points);
    expect(s.distanceM).toBeCloseTo(REF.alpine.distance, 1);
    expect(s.ascentM).toBeCloseTo(REF.alpine.ascent, 1);
    expect(s.descentM).toBeCloseTo(REF.alpine.descent, 1);
    expect(s.minEleM).toBe(REF.alpine.min);
    expect(s.maxEleM).toBeCloseTo(REF.alpine.max, 5);
    expect(s.durationS).toBe(REF.alpine.durationS);
    expect(s.movingTimeS).toBe(REF.alpine.movingS);
    expect(s.startTime).toBe(REF.alpine.start);
    expect(s.highestPoint?.ele).toBeCloseTo(REF.alpine.max, 5);
    expect(s.startPoint?.ele).toBe(700);
    expect(s.endPoint).toBeDefined();
  });

  it('two-tracks as segments equals sum of the originals', () => {
    const t = parseGpx(fixtureText('two-tracks.gpx'));
    const s = computeStats(t.segments);
    expect(s.distanceM).toBeCloseTo(REF.loopA.distance + REF.loopB.distance, 1);
    expect(s.ascentM).toBeCloseTo(REF.loopA.ascent + REF.loopB.ascent, 1);
    expect(s.descentM).toBeCloseTo(REF.loopA.descent + REF.loopB.descent, 1);
    expect(s.minEleM).toBe(REF.loopB.min);
    expect(s.maxEleM).toBe(REF.loopB.max);
    // total duration spans both tracks (first to last timestamp)
    expect(s.durationS).toBeGreaterThan(REF.loopA.durationS);
    // moving time excludes the gap between tracks
    expect(s.movingTimeS).toBeCloseTo(REF.loopA.durationS * 2, 0);
  });

  it('no elevation / no time', () => {
    const s = computeStats(parseGpx(fixtureText('no-metadata.gpx')).points);
    expect(s.distanceM).toBeCloseTo(REF.bare.distance, 1);
    expect(s.ascentM).toBe(0);
    expect(s.minEleM).toBeUndefined();
    expect(s.durationS).toBeUndefined();
    expect(s.movingTimeS).toBeUndefined();
    expect(s.highestPoint).toBeUndefined();
  });

  it('empty input', () => {
    const s = computeStats([]);
    expect(s).toEqual({ pointCount: 0, distanceM: 0, ascentM: 0, descentM: 0 });
  });
});

describe('simplifyTrack', () => {
  it('reduces points, keeps distance within 2% and endpoints/attributes', () => {
    const pts = parseGpx(fixtureText('alpine-climb.gpx')).points;
    const simple = simplifyTrack(pts, 10);
    expect(simple.length).toBeLessThan(pts.length);
    expect(simple[0]).toBe(pts[0]);
    expect(simple[simple.length - 1]).toBe(pts[pts.length - 1]);
    expect(simple.every((p) => p.ele !== undefined && p.time !== undefined)).toBe(true);
    const d0 = computeStats(pts).distanceM;
    const d1 = computeStats(simple).distanceM;
    expect(Math.abs(d1 - d0) / d0).toBeLessThan(0.02);
  });

  it('tolerance 0 / tiny input keeps everything', () => {
    const pts = parseGpx(fixtureText('no-metadata.gpx')).points;
    expect(simplifyTrack(pts, 0)).toHaveLength(pts.length);
    expect(simplifyTrack(pts.slice(0, 2))).toHaveLength(2);
  });
});

describe('elevationProfile', () => {
  const pts = parseGpx(fixtureText('alpine-climb.gpx')).points;
  it('caps samples and covers full distance', () => {
    const p = elevationProfile(pts, 100);
    expect(p).toHaveLength(100);
    expect(p[0]!.d).toBe(0);
    expect(p[99]!.d).toBeCloseTo(computeStats(pts).distanceM, -1);
    for (let i = 1; i < p.length; i++) expect(p[i]!.d).toBeGreaterThanOrEqual(p[i - 1]!.d);
  });
  it('default 300, small tracks untouched, no ele -> empty', () => {
    expect(elevationProfile(pts)).toHaveLength(300);
    expect(elevationProfile(pts.slice(0, 10), 300)).toHaveLength(10);
    expect(elevationProfile(parseGpx(fixtureText('no-metadata.gpx')).points)).toEqual([]);
  });
});

describe('polyline', () => {
  it('decodes the Google reference example', () => {
    const pts = decodePolyline('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
    expect(pts).toEqual([
      { lat: 38.5, lon: -120.2 },
      { lat: 40.7, lon: -120.95 },
      { lat: 43.252, lon: -126.453 },
    ]);
    expect(encodePolyline(pts)).toBe('_p~iF~ps|U_ulLnnqC_mqNvxq`@');
  });

  it('round-trips a real track (1e-5 deg precision)', () => {
    const pts = parseGpx(fixtureText('alpine-climb.gpx')).points;
    const back = decodePolyline(encodePolyline(pts));
    expect(back).toHaveLength(pts.length);
    for (let i = 0; i < pts.length; i += 37) {
      expect(Math.abs(back[i]!.lat - pts[i]!.lat)).toBeLessThanOrEqual(5e-6 + 1e-12);
      expect(Math.abs(back[i]!.lon - pts[i]!.lon)).toBeLessThanOrEqual(5e-6 + 1e-12);
    }
  });

  it('handles empty and truncated input', () => {
    expect(decodePolyline('')).toEqual([]);
    expect(() => decodePolyline('_p~iF~ps|')).toThrow();
  });
});

describe('export', () => {
  const pts = parseGpx(fixtureText('alpine-climb.gpx')).points;

  it('WKT uses lon lat order', () => {
    const wkt = toWktLineString([
      { lat: 47.5, lon: 11.25 },
      { lat: 47.6, lon: 11.35, ele: 900 },
    ]);
    expect(wkt).toBe('LINESTRING(11.25 47.5, 11.35 47.6)');
    expect(() => toWktLineString([{ lat: 1, lon: 1 }])).toThrow();
    const full = toWktLineString(pts);
    expect(full.startsWith('LINESTRING(')).toBe(true);
    expect(full.split(',').length).toBe(pts.length);
  });

  it('GPX export re-parses with same points, stats and metadata', () => {
    const xml = toGpx(pts, { name: 'Tour <1> & "Co"' });
    const back = parseGpx(xml);
    expect(back.name).toBe('Tour <1> & "Co"');
    expect(back.points).toHaveLength(pts.length);
    const a = computeStats(pts);
    const b = computeStats(back.points);
    expect(b.distanceM).toBeCloseTo(a.distanceM, 0);
    expect(b.ascentM).toBeCloseTo(a.ascentM, 0);
    expect(b.durationS).toBe(a.durationS);
  });

  it('GPX export of bare points', () => {
    const back = parseGpx(toGpx([{ lat: 1, lon: 2 }, { lat: 1.5, lon: 2.5 }]));
    expect(back.points).toEqual([{ lat: 1, lon: 2 }, { lat: 1.5, lon: 2.5 }]);
  });

  it('bbox', () => {
    expect(bbox([])).toBeNull();
    expect(bbox([{ lat: 1, lon: 5 }, { lat: 3, lon: 2 }])).toEqual({ minLat: 1, minLon: 2, maxLat: 3, maxLon: 5 });
  });
});

describe('parseTrackFile', () => {
  it('plain gpx', async () => {
    const t = await parseTrackFile('Alpine.GPX', toArrayBuffer(fixtureBuf('alpine-climb.gpx')));
    expect(t.points).toHaveLength(REF.alpine.points);
  });

  it('gpx.gz', async () => {
    const gz = gzipSync(fixtureBuf('alpine-climb.gpx'));
    const t = await parseTrackFile('tour.gpx.gz', toArrayBuffer(gz));
    expect(t.points).toHaveLength(REF.alpine.points);
  });

  it('rejects corrupt gz, unknown extension', async () => {
    await expect(parseTrackFile('x.gpx.gz', new Uint8Array([1, 2, 3]).buffer)).rejects.toThrow(GpxParseError);
    await expect(parseTrackFile('x.txt', new ArrayBuffer(4))).rejects.toThrow(GpxParseError);
  });
});

describe('parseFit', () => {
  const t0 = Date.UTC(2025, 5, 1, 8, 0, 0);
  const recs = Array.from({ length: 20 }, (_, i) => ({
    lat: 47.25 + i * 0.001,
    lon: 11.4 + i * 0.001,
    ele: 600 + i * 5,
    time: t0 + i * 10_000,
  }));
  const fit = makeFit(recs);

  it('parses a synthetic FIT file', async () => {
    const t = await parseFit(fit);
    expect(t.points).toHaveLength(20);
    expect(t.points[0]!.lat).toBeCloseTo(47.25, 5);
    expect(t.points[0]!.lon).toBeCloseTo(11.4, 5);
    expect(t.points[19]!.ele).toBeCloseTo(695, 0);
    expect(t.points[1]!.time! - t.points[0]!.time!).toBe(10_000);
    expect(t.time).toBe(t0);
  });

  it('works via parseTrackFile, also gzipped', async () => {
    const a = await parseTrackFile('ride.fit', toArrayBuffer(fit));
    const b = await parseTrackFile('ride.fit.gz', toArrayBuffer(gzipSync(fit)));
    expect(a.points).toHaveLength(20);
    expect(b.points).toEqual(a.points);
  });

  it('rejects garbage', async () => {
    await expect(parseFit(new Uint8Array(40))).rejects.toThrow();
  });
});

describe('type sanity', () => {
  it('TrackPoint shape', () => {
    const p: TrackPoint = { lat: 1, lon: 2 };
    expect(p).toBeDefined();
  });
});
