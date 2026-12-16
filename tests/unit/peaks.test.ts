import { describe, expect, it } from 'vitest';
import { findPeaksNearTrack, nearestPeak, searchPeaks } from '../../lib/peaks';

describe('peaks', () => {
  it('finds Großglockner on a track over the summit, not its lower neighbour', () => {
    const track = [
      { lat: 47.0735, lon: 12.6935 },
      { lat: 47.0745, lon: 12.6941 },
      { lat: 47.0755, lon: 12.6947 },
    ];
    const peaks = findPeaksNearTrack(track, 100);
    const g = peaks.find((p) => /gro(ß|ss)glockner/i.test(p.name));
    expect(g).toBeDefined();
    expect(g!.ele).toBe(3798);
    expect(peaks.some((p) => p.name === 'Kleinglockner')).toBe(false);
  });

  it('returns peaks in track order', () => {
    // Zugspitze -> Zugspitzeck-ish direction is irrelevant; just check both orders mirror each other
    const a = { lat: 47.4212, lon: 10.9863 };
    const b = { lat: 47.0745, lon: 12.6941 };
    const fwd = findPeaksNearTrack([a, b], 100).map((p) => p.id);
    const rev = findPeaksNearTrack([b, a], 100).map((p) => p.id);
    expect(fwd.length).toBeGreaterThanOrEqual(2);
    expect(rev).toEqual([...fwd].reverse());
  });

  it('finds nothing far from any peak with tiny radius', () => {
    expect(findPeaksNearTrack([{ lat: 48.2, lon: 16.37 }], 50)).toEqual([]);
    expect(findPeaksNearTrack([], 50)).toEqual([]);
  });

  it('search zugspitze', () => {
    const r = searchPeaks('zugspitze');
    expect(r[0].name).toBe('Zugspitze');
    expect(r[0].ele).toBe(2962);
  });

  it('search is umlaut / ß insensitive', () => {
    for (const q of ['grossglockner', 'Großglockner', 'GROSSGLOCKNER', 'grossglock']) {
      const r = searchPeaks(q);
      expect(r.some((p) => p.ele === 3798 && /gro(ß|ss)glockner/i.test(p.name))).toBe(true);
    }
    expect(searchPeaks('   ')).toEqual([]);
  });

  it('nearestPeak', () => {
    expect(nearestPeak(47.0745, 12.6941, 200)?.ele).toBe(3798);
    expect(nearestPeak(48.2, 16.37, 100)).toBeNull();
  });
});

describe('Haupt-/Nebengipfel', () => {
  it('Grossglockner ist Hauptgipfel, Kleinglockner Nebengipfel von ihm', async () => {
    const { rankPeak, searchPeaks: sp } = await import('../../lib/peaks');
    const gross = sp('grossglockner').find((p) => p.ele === 3798)!;
    expect(rankPeak(gross).role).toBe('main');
    const klein = sp('kleinglockner').find((p) => p.name === 'Kleinglockner');
    if (klein) {
      const r = rankPeak(klein);
      expect(r.role).toBe('sub');
      expect(r.parent?.ele).toBeGreaterThan(klein.ele!);
    }
  });

  it('Liste nicht besuchter Gipfel: schliesst besuchte aus und filtert Nebengipfel', async () => {
    const { listUnvisitedPeaks, searchPeaks: sp } = await import('../../lib/peaks');
    const gross = sp('grossglockner').find((p) => p.ele === 3798)!;
    const all = listUnvisitedPeaks({ visitedKeys: new Set(), minEle: 3500, mainOnly: false, limit: 1000 });
    expect(all.peaks.some((p) => p.id === gross.id)).toBe(true);
    const visited = listUnvisitedPeaks({ visitedKeys: new Set([`osm:${gross.id}`]), minEle: 3500, mainOnly: false, limit: 1000 });
    expect(visited.peaks.some((p) => p.id === gross.id)).toBe(false);
    const main = listUnvisitedPeaks({ visitedKeys: new Set(), minEle: 3500, mainOnly: true, limit: 1000 });
    expect(main.total).toBeLessThan(all.total);
    expect(main.peaks.every((p) => p.rank.role === 'main')).toBe(true);
    expect(all.peaks.every((p, i, a) => i === 0 || a[i - 1].ele! >= p.ele!)).toBe(true);
  });
});

describe('Mindesthoehe 0', () => {
  it('keine Einschraenkung liefert mehr Treffer als ab 1000 m', async () => {
    const { listUnvisitedPeaks } = await import('../../lib/peaks');
    const base = { visitedKeys: new Set<string>(), mainOnly: false, limit: 5 };
    expect(listUnvisitedPeaks({ ...base, minEle: 0 }).total).toBeGreaterThan(listUnvisitedPeaks({ ...base, minEle: 1000 }).total);
    expect(listUnvisitedPeaks({ ...base, minEle: 0 }).peaks).toHaveLength(5);
  });
});
