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
