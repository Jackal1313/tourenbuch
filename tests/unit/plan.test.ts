import { describe, expect, it } from "vitest";
import { buildPlanComparison, planDateChanged, planSnapshot } from "@/lib/plan";

const planned = { date: "2026-08-01", endDate: null, distanceM: 12000, ascentM: 1000, descentM: 1000, durationS: 18000, maxAltM: 2500 };

describe("plan", () => {
  it("friert die Plan-Werte ein", () => {
    expect(planSnapshot({ ...planned, extra: 1 } as typeof planned)).toEqual(planned);
  });

  it("vergleicht Plan und Ist mit Differenz", () => {
    const rows = buildPlanComparison(planSnapshot(planned), { ...planned, distanceM: 13500, ascentM: 900, durationS: 18000, maxAltM: null });
    const by = Object.fromEntries(rows.map((r) => [r.metric, r]));
    expect(by.distanceM).toMatchObject({ plan: 12000, actual: 13500, diff: 1500 });
    expect(by.ascentM!.diff).toBe(-100);
    expect(by.durationS!.diff).toBe(0);
    expect(by.maxAltM).toMatchObject({ plan: 2500, actual: null, diff: null });
  });

  it("laesst Kennzahlen ohne Werte weg", () => {
    const empty = { ...planned, distanceM: null, ascentM: null, descentM: null, durationS: null, maxAltM: null };
    expect(buildPlanComparison(planSnapshot(empty), empty)).toEqual([]);
  });

  it("erkennt verschobenes Datum", () => {
    expect(planDateChanged(planSnapshot(planned), { date: "2026-08-02" })).toBe(true);
    expect(planDateChanged(planSnapshot(planned), { date: "2026-08-01" })).toBe(false);
    expect(planDateChanged(planSnapshot({ ...planned, date: null }), { date: "2026-08-01" })).toBe(false);
  });
});
