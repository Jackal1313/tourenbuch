import { describe, expect, it } from "vitest";
import { expandPeakRows } from "@/lib/db/repos/tours";

describe("Gipfel-/Routenzeilen", () => {
  it("Aufstieg und Abstieg bekommen Rollen und gleiche Reihenfolge", () => {
    const rows = expandPeakRows([
      { name: "A", up: { name: "Stüdlgrat" }, down: { name: "Normalweg" } },
      { name: "B", up: { name: "Normalweg" } },
      { name: "C" },
      { name: "D", down: { name: "Abstieg" } },
    ]);
    expect(rows.map((r) => [r.peak.name, r.sortOrder, r.role, r.route?.name ?? null])).toEqual([
      ["A", 0, "up", "Stüdlgrat"],
      ["A", 0, "down", "Normalweg"],
      ["B", 1, null, "Normalweg"],
      ["C", 2, null, null],
      ["D", 3, "down", "Abstieg"],
    ]);
  });
});
