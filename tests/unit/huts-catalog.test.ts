import { describe, expect, it } from "vitest";
import { allCatalogHuts, catalogHasHutres, findCatalogHutsNearTrack, getCatalogHut, matchCatalogHutNames, searchCatalogHuts } from "@/lib/huts";
import { isHutRef } from "@/lib/types";

describe("Huettenkatalog (data/huts.json.gz)", () => {
  it("hat einen sinnvollen Umfang und gueltige, eindeutige Referenzen", () => {
    const all = allCatalogHuts();
    expect(all.length).toBeGreaterThan(3000);
    expect(all.every((h) => isHutRef(h.ref))).toBe(true);
    expect(new Set(all.map((h) => h.ref)).size).toBe(all.length);
    expect(all.every((h) => Number.isFinite(h.lat) && Number.isFinite(h.lon) && h.name)).toBe(true);
    expect(typeof catalogHasHutres()).toBe("boolean");
  });

  it("Suche ist umlaut- und akzentunempfindlich", () => {
    for (const q of ["studlhutte", "Stüdlhütte", "stuedlhuette"]) {
      expect(searchCatalogHuts(q).some((h) => /^St.dlh.tte$/.test(h.name))).toBe(true);
    }
    expect(searchCatalogHuts("")).toEqual([]);
    expect(searchCatalogHuts("xyzxyzxyz")).toEqual([]);
  });

  it("schlaegt Huetten am Track vor (<= 100 m), nicht ausserhalb", () => {
    const track = [
      { lat: 47.054, lon: 12.68 },
      { lat: 47.05483, lon: 12.68109 },
      { lat: 47.056, lon: 12.682 },
    ];
    const near = findCatalogHutsNearTrack(track, 100);
    expect(near.some((h) => /^St.dlh.tte$/.test(h.name))).toBe(true);
    expect(findCatalogHutsNearTrack([{ lat: 47.054, lon: 12.0 }, { lat: 47.055, lon: 12.0 }], 100)).toEqual([]);
    expect(findCatalogHutsNearTrack([], 100)).toEqual([]);
  });

  it("bildet importierte Namen eindeutig ab, sonst nicht", () => {
    const [studl, unknown] = matchCatalogHutNames(["Stüdlhütte", "Gibts Nicht Hütte"]);
    expect(studl!.hut?.name).toMatch(/^St.dlh.tte$/);
    expect(unknown!.hut).toBeNull();
    expect(getCatalogHut(studl!.hut!.ref)).toBe(studl!.hut);
  });
});
