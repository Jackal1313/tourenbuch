import { describe, expect, it } from "vitest";
import { importedToFormInitial, importStatus } from "@/lib/importers/to-form";

describe("importedToFormInitial", () => {
  it("Status: Vergangenheit = gemacht, sonst geplant", () => {
    expect(importStatus(undefined, "2026-05-01")).toBe("idea");
    expect(importStatus("2026-05-01", "2026-05-01")).toBe("idea");
    expect(importStatus("2026-06-01", "2026-05-01")).toBe("idea");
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
    expect(f).toMatchObject({ status: "idea", distanceKm: "12,34", ascentM: "2100", duration: "5:30", maxAltM: "2713", type: "alpine", source: "url", date: "" });
    expect(f.notes).toContain("Schöne Tour");
    expect(f.notes).toContain("Watzmannhaus");
    expect(f.peaks[0]).toMatchObject({ osmId: 5, name: "Hocheck", up: { name: "Normalweg", routeId: null } });
    expect(f.difficulties).toEqual([{ scale: "sac_alpine", grade: "ZS" }]);
  });
  it("Idee: Status idea, Quelldatum nur als Notiz, kein Datum", () => {
    const t = { title: "Tour", sourceUrl: "https://a.de/t", date: "2025-06-01", endDate: "2025-06-03" };
    const idea = importedToFormInitial(t, [], "2026-05-01", "idea");
    expect(idea).toMatchObject({ status: "idea", date: "", endDate: "" });
    expect(idea.notes).toContain("Datum laut Quelle: 01.06.2025 – 03.06.2025");
    // ohne kind: alter Weg (Vergangenheit = gemacht)
    expect(importedToFormInitial(t, [], "2026-05-01")).toMatchObject({ status: "done", date: "2025-06-01" });
  });
});
