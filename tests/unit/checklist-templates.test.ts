import { describe, expect, it } from "vitest";
import { checklistTemplate, CHECKLIST_TEMPLATES, missingTemplateItems } from "@/lib/checklist-templates";
import { TOUR_TYPES } from "@/lib/types";

describe("Packlisten-Vorlagen", () => {
  it("hat fuer jeden Tourtyp eine nicht leere Vorlage ohne Dubletten", () => {
    for (const t of TOUR_TYPES) {
      const list = checklistTemplate(t);
      expect(list.length, t).toBeGreaterThan(3);
      expect(new Set(list.map((x) => x.toLowerCase())).size, t).toBe(list.length);
    }
    expect(Object.keys(CHECKLIST_TEMPLATES).sort()).toEqual([...TOUR_TYPES].sort());
  });

  it("typspezifische Ausruestung", () => {
    expect(checklistTemplate("ski_tour").some((x) => x.includes("LVS"))).toBe(true);
    expect(checklistTemplate("alpine")).toContain("Steigeisen");
    expect(checklistTemplate("mountain_hike")).not.toContain("Steigeisen");
  });

  it("unbekannter Typ faellt auf Sonstige zurueck", () => {
    expect(checklistTemplate("unbekannt")).toEqual(checklistTemplate("other"));
  });

  it("schlaegt nur fehlende Punkte vor (Gross-/Kleinschreibung egal)", () => {
    const missing = missingTemplateItems("hike", ["rucksack", " Wanderschuhe "]);
    expect(missing).not.toContain("Rucksack");
    expect(missing).not.toContain("Wanderschuhe");
    expect(missing).toContain("Regenjacke");
    expect(missingTemplateItems("hike", checklistTemplate("hike"))).toEqual([]);
  });
});
