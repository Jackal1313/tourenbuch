import { describe, expect, it } from "vitest";
import { importedToFormInitial, importStatus } from "@/lib/importers/to-form";

describe("importedToFormInitial", () => {
  it("Status: Vergangenheit = gemacht, sonst geplant", () => {
    expect(importStatus(undefined, "2026-05-01")).toBe("planned");
    expect(importStatus("2026-05-01", "2026-05-01")).toBe("planned");
    expect(importStatus("2026-06-01", "2026-05-01")).toBe("planned");
    expect(importStatus("2025-06-01", "2026-05-01")).toBe("done");
  });

  it("uebernimmt Kennzahlen, Gipfel mit Route, Schwierigkeit, Quelle", () => {
    const f = importedToFormInitial(
      {
        title: "Watzmann-Überschreitung",
        sourceUrl: "https://a.de/t",
        distanceM: 12_340,
        ascentM: 2100,
        durationS: 5.5 * 3600,
        maxAltM: 2713,
        type: "alpine",
        difficulty: [{ scale: "sac_alpine", grade: "ZS" }],
        description: "Schöne Tour",
        huts: [{ name: "Watzmannhaus" }],
      },
      [{ name: "Hocheck", osmId: 5, ele: 2651, route: "Normalweg" }],
      "2026-05-01",
    );
    expect(f).toMatchObject({ status: "planned", distanceKm: "12,34", ascentM: "2100", duration: "5:30", maxAltM: "2713", type: "alpine", source: "url", date: "" });
    expect(f.notes).toContain("Schöne Tour");
    expect(f.notes).toContain("Watzmannhaus");
    expect(f.peaks[0]).toMatchObject({ osmId: 5, name: "Hocheck", up: { name: "Normalweg", routeId: null } });
    expect(f.difficulties).toEqual([{ scale: "sac_alpine", grade: "ZS" }]);
  });
});
