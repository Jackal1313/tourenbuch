import { describe, expect, it } from "vitest";
import { computeStats, difficultyDistribution, highestPoint, type StatTour } from "@/lib/stats";

let n = 0;
function t(o: Partial<StatTour> = {}): StatTour {
  n++;
  return {
    id: `t${n}`,
    title: `Tour ${n}`,
    date: "2026-07-10",
    type: "mountain_hike",
    distanceM: 10_000,
    ascentM: 1000,
    durationS: 3600 * 5,
    maxAltM: 2500,
    difficulties: [],
    peaks: [],
    ...o,
  };
}

describe("computeStats", () => {
  const tours = [
    t({ date: "2026-07-10", ascentM: 1200, distanceM: 12_000, durationS: 18000, peaks: [{ name: "Hochkönig", ele: 2941 }] }),
    t({ date: "2026-07-20", ascentM: 800, distanceM: 8000, durationS: 10800, type: "via_ferrata" }),
    t({ date: "2025-09-01", ascentM: 2000, distanceM: 20_000, durationS: 28800, type: "alpine", peaks: [{ name: "Großglockner", ele: 3798 }], difficulties: [{ scale: "sac_alpine", grade: "ZS" }] }),
    t({ date: null, ascentM: 500, distanceM: null, durationS: null }),
  ];

  it("summiert Gesamtwerte inklusive Touren ohne Datum", () => {
    const s = computeStats(tours);
    expect(s.totals).toEqual({ count: 4, distanceM: 40_000, ascentM: 4500, durationS: 57600 });
    expect(s.years).toEqual([2026, 2025]);
    expect(s.year).toBeNull();
  });

  it("Jahresfilter begrenzt Summen, Monate, Typen; byYear bleibt vollstaendig", () => {
    const s = computeStats(tours, 2026);
    expect(s.totals).toMatchObject({ count: 2, ascentM: 2000 });
    expect(s.byMonth).toHaveLength(12);
    expect(s.byMonth[6]).toMatchObject({ month: 7, count: 2, ascentM: 2000 });
    expect(s.byMonth.filter((m) => m.count > 0)).toHaveLength(1);
    expect(s.byType.map((b) => b.type).sort()).toEqual(["mountain_hike", "via_ferrata"]);
    expect(s.byYear.map((y) => [y.year, y.count])).toEqual([
      [2025, 1],
      [2026, 2],
    ]);
    expect(s.highest).toMatchObject({ name: "Hochkönig", ele: 2941 });
  });

  it("ohne Filter: Monate ueber alle Jahre, hoechster Gipfel gesamt", () => {
    const s = computeStats(tours);
    expect(s.byMonth[8]).toMatchObject({ month: 9, count: 1, ascentM: 2000 });
    expect(s.highest).toMatchObject({ name: "Großglockner", ele: 3798 });
    expect(s.peakCount).toBe(2);
  });

  it("Typen nach Anzahl absteigend", () => {
    const s = computeStats([t(), t(), t({ type: "alpine" })]);
    expect(s.byType[0]).toMatchObject({ type: "mountain_hike", count: 2 });
  });

  it("leere Liste", () => {
    const s = computeStats([]);
    expect(s.totals.count).toBe(0);
    expect(s.highest).toBeNull();
    expect(s.difficulty).toEqual([]);
  });
});

describe("highestPoint", () => {
  it("faellt ohne Gipfelhoehen auf den hoechsten Punkt der Tour zurueck", () => {
    expect(highestPoint([t({ maxAltM: 1800, title: "Runde" }), t({ maxAltM: 2100, title: "Grat" })])).toMatchObject({ name: "Grat", ele: 2100 });
    expect(highestPoint([t({ maxAltM: null })])).toBeNull();
  });
});

describe("difficultyDistribution", () => {
  it("sortiert Grade nach Skalen-Index, nicht alphabetisch; zaehlt je Tour einmal", () => {
    const d = difficultyDistribution([
      t({ difficulties: [{ scale: "sac_hiking", grade: "T3" }, { scale: "sac_hiking", grade: "T3" }] }),
      t({ difficulties: [{ scale: "sac_hiking", grade: "T1" }] }),
      t({ difficulties: [{ scale: "sac_hiking", grade: "T3" }, { scale: "sac_alpine", grade: "WS+" }, { scale: "sac_alpine", grade: "L" }] }),
    ]);
    const hiking = d.find((x) => x.scale === "sac_hiking")!;
    expect(hiking.grades.map((g) => [g.grade, g.count])).toEqual([
      ["T1", 1],
      ["T3", 2],
    ]);
    const alpine = d.find((x) => x.scale === "sac_alpine")!;
    expect(alpine.grades.map((g) => g.grade)).toEqual(["L", "WS+"]);
    expect(d[0]!.scale).toBe("sac_hiking");
  });
});
