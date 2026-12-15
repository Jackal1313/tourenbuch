/**
 * Plan vs. Ist: Beim Markieren einer geplanten Tour als "gemacht" werden die Plan-Werte
 * eingefroren (`tours.plan`); die Tour selbst traegt danach die tatsaechlichen Werte.
 * Rein (kein DB-Zugriff), siehe tests/unit/plan.test.ts.
 */
import type { PlanSnapshot } from "./types";

export type PlanSource = {
  date: string | null;
  endDate: string | null;
  distanceM: number | null;
  ascentM: number | null;
  descentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
};

export function planSnapshot(t: PlanSource): PlanSnapshot {
  return {
    date: t.date,
    endDate: t.endDate,
    distanceM: t.distanceM,
    ascentM: t.ascentM,
    descentM: t.descentM,
    durationS: t.durationS,
    maxAltM: t.maxAltM,
  };
}

export type PlanMetric = "distanceM" | "ascentM" | "descentM" | "durationS" | "maxAltM";

export interface PlanComparisonRow {
  metric: PlanMetric;
  label: string;
  unit: "m" | "s";
  plan: number | null;
  actual: number | null;
  /** Ist minus Plan; null, wenn einer der Werte fehlt. */
  diff: number | null;
}

const METRICS: { metric: PlanMetric; label: string; unit: "m" | "s" }[] = [
  { metric: "distanceM", label: "Strecke", unit: "m" },
  { metric: "ascentM", label: "Aufstieg", unit: "m" },
  { metric: "descentM", label: "Abstieg", unit: "m" },
  { metric: "durationS", label: "Dauer", unit: "s" },
  { metric: "maxAltM", label: "Höchster Punkt", unit: "m" },
];

/** Zeilen fuer die Vergleichstabelle; Kennzahlen ohne Plan- und Ist-Wert entfallen. */
export function buildPlanComparison(plan: PlanSnapshot, actual: PlanSource): PlanComparisonRow[] {
  return METRICS.flatMap(({ metric, label, unit }) => {
    const p = plan[metric];
    const a = actual[metric];
    if (p == null && a == null) return [];
    return [{ metric, label, unit, plan: p, actual: a, diff: p != null && a != null ? a - p : null }];
  });
}

/** Wurde das Datum gegenueber dem Plan verschoben? */
export function planDateChanged(plan: PlanSnapshot, actual: Pick<PlanSource, "date">): boolean {
  return Boolean(plan.date && actual.date && plan.date !== actual.date);
}
