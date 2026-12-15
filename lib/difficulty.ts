/**
 * Schwierigkeitsskalen (PLAN.md "Schwierigkeitsskalen").
 *
 * Jede Skala hat geordnete Grade; der Index im Array ist die Sortierreihenfolge
 * (Filter "ab Grad X", Statistik). Gespeichert wird der Grad als Text in
 * `tour_difficulties (tour_id, scale, grade)`, mehrere Skalen pro Tour moeglich.
 *
 * Farben:
 * - SAC-Wanderskala nach Wegmarkierung: T1 gelb, T2–T3 weiss-rot-weiss, T4–T6 weiss-blau-weiss
 * - alle anderen Skalen: Verlauf Gletscherblau -> Alpenglühen -> Schiefer nach Grad-Index
 */
import type { DifficultyScale, TourType } from "./types";

export interface ScaleDefinition {
  id: DifficultyScale;
  /** Deutscher Anzeigename. */
  label: string;
  /** Geordnete Grade, leichtester zuerst. Leer bei `free` (Freitext). */
  grades: readonly string[];
}

const withPlusMinus = (bases: readonly string[]): string[] =>
  bases.flatMap((b) => [`${b}-`, b, `${b}+`]);

const SAC_ALPINE_GRADES = withPlusMinus(["L", "WS", "ZS", "S", "SS", "AS", "EX"]);

const WI_GRADES = Array.from({ length: 7 }, (_, i) => [`WI${i + 1}`, `WI${i + 1}+`]).flat();

const MIXED_GRADES = Array.from({ length: 12 }, (_, i) => `M${i + 1}`);

const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X", "XI", "XII"];
/** UIAA: I, II plain; III bis XI mit -/+; XII-, XII. */
const UIAA_GRADES = [
  "I",
  "II",
  ...withPlusMinus(ROMAN.slice(2, 11)),
  "XII-",
  "XII",
];

/** Franzoesisch: 1, 2, 3, 4a–4c, dann 5a bis 9c jeweils mit +. */
const FRENCH_GRADES = [
  "1",
  "2",
  "3",
  "4a",
  "4b",
  "4c",
  ...[5, 6, 7, 8, 9].flatMap((n) => ["a", "b", "c"].flatMap((l) => [`${n}${l}`, `${n}${l}+`])),
].filter((g) => g !== "9c+");

export const SCALES: Record<DifficultyScale, ScaleDefinition> = {
  sac_hiking: {
    id: "sac_hiking",
    label: "SAC-Wanderskala",
    grades: ["T1", "T2", "T3", "T4", "T5", "T6"],
  },
  via_ferrata: {
    id: "via_ferrata",
    label: "Klettersteig (Schall)",
    grades: ["A", "A/B", "B", "B/C", "C", "C/D", "D", "D/E", "E", "E/F", "F"],
  },
  sac_alpine: { id: "sac_alpine", label: "SAC-Hochtourenskala", grades: SAC_ALPINE_GRADES },
  sac_ski: { id: "sac_ski", label: "SAC-Skitourenskala", grades: SAC_ALPINE_GRADES },
  sac_snowshoe: {
    id: "sac_snowshoe",
    label: "SAC-Schneeschuhskala",
    grades: ["WT1", "WT2", "WT3", "WT4", "WT5", "WT6"],
  },
  wi: { id: "wi", label: "Eisklettern (WI)", grades: WI_GRADES },
  mixed: { id: "mixed", label: "Mixed (M)", grades: MIXED_GRADES },
  uiaa: { id: "uiaa", label: "UIAA", grades: UIAA_GRADES },
  french: { id: "french", label: "Französisch", grades: FRENCH_GRADES },
  free: { id: "free", label: "Frei (Text)", grades: [] },
};

/** Vorgeschlagene Standardskala je Tourtyp. */
export const DEFAULT_SCALE_FOR_TYPE: Record<TourType, DifficultyScale> = {
  hike: "sac_hiking",
  mountain_hike: "sac_hiking",
  via_ferrata: "via_ferrata",
  alpine: "sac_alpine",
  ski_tour: "sac_ski",
  snowshoe: "sac_snowshoe",
  ice_climbing: "wi",
  climbing: "uiaa",
  trail_run: "sac_hiking",
  bike: "free",
  other: "free",
};

/** Index des Grades in seiner Skala (fuer Sortierung/Filter), -1 wenn unbekannt oder Freitext. */
export function gradeIndex(scale: DifficultyScale, grade: string): number {
  return SCALES[scale].grades.indexOf(grade.trim());
}

export function isValidGrade(scale: DifficultyScale, grade: string): boolean {
  if (scale === "free") return grade.trim().length > 0;
  return gradeIndex(scale, grade) >= 0;
}

/** Vergleich zweier Grade derselben Skala (fuer Array.sort). Unbekannte Grade ans Ende. */
export function compareGrades(scale: DifficultyScale, a: string, b: string): number {
  const ia = gradeIndex(scale, a);
  const ib = gradeIndex(scale, b);
  if (ia === -1 && ib === -1) return a.localeCompare(b, "de");
  if (ia === -1) return 1;
  if (ib === -1) return -1;
  return ia - ib;
}

// ---------------------------------------------------------------------------
// Farben
// ---------------------------------------------------------------------------

export type HikingMarking = "yellow" | "white-red-white" | "white-blue-white";

export interface GradeColor {
  /** Hauptfarbe (Hintergrund eines Badges). */
  bg: string;
  /** Gut lesbare Textfarbe auf `bg`. */
  fg: string;
  /** Nur SAC-Wanderskala: Wegmarkierung (fuer gestreifte Darstellung). */
  marking?: HikingMarking;
  /** Nur bei Markierung: Farbe der Mittelstreifen (rot/blau). */
  stripe?: string;
}

/** Feste Farben, bewusst unabhaengig vom Hell/Dunkel-Theme (Markierungsfarben). */
export const DIFFICULTY_COLORS = {
  markingYellow: "#F2C230",
  markingRed: "#D0312D",
  markingBlue: "#2563A8",
  markingWhite: "#FFFFFF",
  /** Verlaufsstuetzpunkte: Gletscherblau -> Alpenglühen -> Schiefer */
  gradient: ["#3E7CA6", "#E0684B", "#1E2422"] as const,
} as const;

function hexToRgb(hex: string): [number, number, number] {
  const h = hex.replace("#", "");
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
}

function rgbToHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/** Lineare Interpolation entlang der Stuetzpunkte; t in [0, 1]. */
export function interpolateColor(stops: readonly string[], t: number): string {
  const clamped = Math.min(1, Math.max(0, t));
  if (stops.length === 1) return stops[0].toUpperCase();
  const pos = clamped * (stops.length - 1);
  const i = Math.min(Math.floor(pos), stops.length - 2);
  const f = pos - i;
  const a = hexToRgb(stops[i]);
  const b = hexToRgb(stops[i + 1]);
  return rgbToHex([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
}

/** Relative Helligkeit (vereinfacht), um Text schwarz oder weiss zu waehlen. */
function readableText(bg: string): string {
  const [r, g, b] = hexToRgb(bg);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.6 ? "#1E2422" : "#FFFFFF";
}

export function gradeColor(scale: DifficultyScale, grade: string): GradeColor {
  if (scale === "sac_hiking") {
    const idx = gradeIndex(scale, grade);
    if (idx === 0) return { bg: DIFFICULTY_COLORS.markingYellow, fg: "#1E2422", marking: "yellow" };
    if (idx === 1 || idx === 2)
      return {
        bg: DIFFICULTY_COLORS.markingWhite,
        fg: "#1E2422",
        marking: "white-red-white",
        stripe: DIFFICULTY_COLORS.markingRed,
      };
    if (idx >= 3)
      return {
        bg: DIFFICULTY_COLORS.markingWhite,
        fg: "#1E2422",
        marking: "white-blue-white",
        stripe: DIFFICULTY_COLORS.markingBlue,
      };
  }
  const grades = SCALES[scale].grades;
  const idx = gradeIndex(scale, grade);
  if (idx < 0 || grades.length < 2) {
    const bg = "#5B6670"; // Fels: neutral fuer Freitext/unbekannt
    return { bg, fg: readableText(bg) };
  }
  const bg = interpolateColor(DIFFICULTY_COLORS.gradient, idx / (grades.length - 1));
  return { bg, fg: readableText(bg) };
}
