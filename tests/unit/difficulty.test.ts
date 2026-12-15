import { describe, expect, it } from "vitest";
import { compareGrades, DEFAULT_SCALE_FOR_TYPE, gradeColor, gradeIndex, interpolateColor, isValidGrade, SCALES } from "@/lib/difficulty";
import { DIFFICULTY_SCALES, TOUR_TYPES } from "@/lib/types";

describe("Skalen", () => {
  it("jede Skala ist definiert und Grade sind eindeutig", () => {
    for (const s of DIFFICULTY_SCALES) {
      const grades = SCALES[s].grades;
      expect(new Set(grades).size).toBe(grades.length);
    }
  });

  it("jeder Tourtyp hat eine Standardskala", () => {
    for (const t of TOUR_TYPES) expect(DIFFICULTY_SCALES).toContain(DEFAULT_SCALE_FOR_TYPE[t]);
  });

  it("Reihenfolgen stimmen", () => {
    expect(SCALES.sac_hiking.grades).toEqual(["T1", "T2", "T3", "T4", "T5", "T6"]);
    expect(gradeIndex("sac_alpine", "ZS+")).toBeGreaterThan(gradeIndex("sac_alpine", "ZS"));
    expect(gradeIndex("sac_alpine", "S-")).toBeGreaterThan(gradeIndex("sac_alpine", "ZS+"));
    expect(gradeIndex("via_ferrata", "C/D")).toBe(5);
    expect(SCALES.wi.grades[0]).toBe("WI1");
    expect(SCALES.wi.grades.at(-1)).toBe("WI7+");
    expect(SCALES.mixed.grades.at(-1)).toBe("M12");
    expect(SCALES.uiaa.grades.at(-1)).toBe("XII");
    expect(SCALES.french.grades.at(-1)).toBe("9c");
    expect(gradeIndex("french", "6a+")).toBeLessThan(gradeIndex("french", "6b"));
  });

  it("Validierung und Sortierung", () => {
    expect(isValidGrade("sac_hiking", "T3")).toBe(true);
    expect(isValidGrade("sac_hiking", "T7")).toBe(false);
    expect(isValidGrade("free", "schwer")).toBe(true);
    expect(isValidGrade("free", "  ")).toBe(false);
    expect(["S", "L", "ZS"].sort((a, b) => compareGrades("sac_alpine", a, b))).toEqual(["L", "ZS", "S"]);
    expect(["X?", "T2", "T1"].sort((a, b) => compareGrades("sac_hiking", a, b))).toEqual(["T1", "T2", "X?"]);
  });
});

describe("Farben", () => {
  it("SAC-Wanderskala nach Markierung", () => {
    expect(gradeColor("sac_hiking", "T1").marking).toBe("yellow");
    expect(gradeColor("sac_hiking", "T2").marking).toBe("white-red-white");
    expect(gradeColor("sac_hiking", "T3").marking).toBe("white-red-white");
    expect(gradeColor("sac_hiking", "T4").marking).toBe("white-blue-white");
    expect(gradeColor("sac_hiking", "T6").marking).toBe("white-blue-white");
  });

  it("Verlauf Gletscherblau -> Alpenglühen -> Schiefer", () => {
    const g = SCALES.sac_alpine.grades;
    expect(gradeColor("sac_alpine", g[0]).bg).toBe("#3E7CA6");
    expect(gradeColor("sac_alpine", g[g.length - 1]).bg).toBe("#1E2422");
    expect(interpolateColor(["#000000", "#FFFFFF"], 0.5)).toBe("#808080");
    expect(interpolateColor(["#3E7CA6", "#E0684B", "#1E2422"], 0.5)).toBe("#E0684B");
  });
});
