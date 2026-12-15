import { describe, expect, it } from 'vitest';
import { allHutsOsm, findHutsNearTrack, searchHutsOsm } from '../../lib/huts-osm';

describe('huts-osm', () => {
  it('has a sane amount of huts', () => {
    expect(allHutsOsm().length).toBeGreaterThan(3000);
  });

  it('finds Stüdlhütte on a track through it', () => {
    const track = [
      { lat: 47.0540, lon: 12.6800 },
      { lat: 47.05483, lon: 12.68109 },
      { lat: 47.0560, lon: 12.6820 },
    ];
    const huts = findHutsNearTrack(track, 100);
    expect(huts.some((h) => /st(ü|ue|u)dlh(ü|ue|u)tte/i.test(h.name))).toBe(true);
  });

  it('finds Erzherzog-Johann-Hütte near Adlersruhe', () => {
    const huts = findHutsNearTrack([{ lat: 47.0695, lon: 12.7005 }, { lat: 47.0705, lon: 12.7025 }], 100);
    expect(huts.some((h) => h.name.startsWith('Erzherzog-Johann') && h.ele === 3454)).toBe(true);
  });

  it('search handles umlauts', () => {
    for (const q of ['studlhutte', 'Stüdlhütte', 'stuedlhuette']) {
      expect(searchHutsOsm(q).some((h) => /^St.dlh.tte$/.test(h.name))).toBe(true);
    }
    expect(searchHutsOsm('erzherzog johann')[0].name).toContain('Erzherzog-Johann');
  });

  it('no huts far away', () => {
    expect(findHutsNearTrack([{ lat: 48.2, lon: 16.37 }], 100)).toEqual([]);
  });
});
