/**
 * Statistik der eigenen gemachten Touren (rein, ohne DB). Die Seite `/stats` laedt die Touren
 * ueber `lib/db/repos/stats.ts` und aggregiert hier.
 */
import { SCALES } from "./difficulty";
import type { DifficultyScale, TourType } from "./types";

export interface StatTour {
  id: string;
  title: string;
  /** `YYYY-MM-DD` oder null. */
  date: string | null;
  type: TourType;
  distanceM: number | null;
  ascentM: number | null;
  durationS: number | null;
  maxAltM: number | null;
  difficulties: { scale: DifficultyScale; grade: string }[];
  peaks: { name: string; ele: number | null }[];
}

export interface Sums {
  count: number;
  distanceM: number;
  ascentM: number;
  durationS: number;
}

export interface MonthBucket extends Sums {
  /** 1 = Januar. */
  month: number;
}

export interface YearBucket extends Sums {
  year: number;
}

export interface TypeBucket extends Sums {
  type: TourType;
}

export interface GradeBucket {
  grade: string;
  /** Position in der Skala (Sortierung); unbekannte Grade hinten. */
  index: number;
  count: number;
}

export interface ScaleDistribution {
  scale: DifficultyScale;
  label: string;
  total: number;
  grades: GradeBucket[];
}

export interface HighestPoint {
  name: string;
  ele: number;
  tourId: string;
  date: string | null;
}

export interface Stats {
  /** Jahre mit mindestens einer datierten Tour, absteigend. */
  years: number[];
  /** Gewaehltes Jahr (oder null = gesamt). */
  year: number | null;
  totals: Sums;
  /** Ohne Jahresfilter ueber alle Jahre summiert (Saisonverlauf), sonst nur das Jahr. */
  byMonth: MonthBucket[];
  /** Immer ueber alle Jahre. */
  byYear: YearBucket[];
  byType: TypeBucket[];
  difficulty: ScaleDistribution[];
  highest: HighestPoint | null;
  peakCount: number;
}

const emptySums = (): Sums => ({ count: 0, distanceM: 0, ascentM: 0, durationS: 0 });

function add(s: Sums, t: StatTour): void {
  s.count += 1;
  s.distanceM += t.distanceM ?? 0;
  s.ascentM += t.ascentM ?? 0;
  s.durationS += t.durationS ?? 0;
}

export function yearOf(date: string | null): number | null {
  if (!date) return null;
  const y = Number(date.slice(0, 4));
  return Number.isInteger(y) ? y : null;
}

function monthOf(date: string | null): number | null {
  if (!date) return null;
  const m = Number(date.slice(5, 7));
  return m >= 1 && m <= 12 ? m : null;
}

export function highestPoint(tours: readonly StatTour[]): HighestPoint | null {
  let best: HighestPoint | null = null;
  for (const t of tours) {
    for (const p of t.peaks) {
      if (p.ele != null && (!best || p.ele > best.ele)) best = { name: p.name, ele: p.ele, tourId: t.id, date: t.date };
    }
  }
  if (best) return best;
  // Ohne Gipfel mit Hoehe: hoechster Punkt einer Tour
  for (const t of tours) {
    if (t.maxAltM != null && (!best || t.maxAltM > best.ele)) best = { name: t.title, ele: t.maxAltM, tourId: t.id, date: t.date };
  }
  return best;
}

export function difficultyDistribution(tours: readonly StatTour[]): ScaleDistribution[] {
  const perScale = new Map<DifficultyScale, Map<string, number>>();
  for (const t of tours) {
    // Gleiche Skala+Grad mehrfach an einer Tour zaehlt nur einmal
    const seen = new Set<string>();
    for (const d of t.difficulties) {
      const key = `${d.scale}\u0000${d.grade}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const m = perScale.get(d.scale) ?? new Map<string, number>();
      m.set(d.grade, (m.get(d.grade) ?? 0) + 1);
      perScale.set(d.scale, m);
    }
  }
  const out: ScaleDistribution[] = [];
  for (const [scale, counts] of perScale) {
    const order = SCALES[scale]?.grades ?? [];
    const grades: GradeBucket[] = [...counts].map(([grade, count]) => {
      const i = order.indexOf(grade);
      return { grade, count, index: i < 0 ? order.length : i };
    });
    grades.sort((a, b) => a.index - b.index || a.grade.localeCompare(b.grade, "de"));
    out.push({ scale, label: SCALES[scale]?.label ?? scale, total: grades.reduce((n, g) => n + g.count, 0), grades });
  }
  const scaleOrder = Object.keys(SCALES);
  return out.sort((a, b) => b.total - a.total || scaleOrder.indexOf(a.scale) - scaleOrder.indexOf(b.scale));
}

export function computeStats(tours: readonly StatTour[], year: number | null = null): Stats {
  const years = [...new Set(tours.map((t) => yearOf(t.date)).filter((y): y is number => y != null))].sort((a, b) => b - a);

  const byYearMap = new Map<number, YearBucket>();
  for (const t of tours) {
    const y = yearOf(t.date);
    if (y == null) continue;
    const b = byYearMap.get(y) ?? { year: y, ...emptySums() };
    add(b, t);
    byYearMap.set(y, b);
  }
  const byYear = [...byYearMap.values()].sort((a, b) => a.year - b.year);

  const scoped = year == null ? tours : tours.filter((t) => yearOf(t.date) === year);

  const totals = emptySums();
  const months: MonthBucket[] = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, ...emptySums() }));
  const typeMap = new Map<TourType, TypeBucket>();
  const peakNames = new Set<string>();
  for (const t of scoped) {
    add(totals, t);
    const m = monthOf(t.date);
    if (m != null) add(months[m - 1]!, t);
    const tb = typeMap.get(t.type) ?? { type: t.type, ...emptySums() };
    add(tb, t);
    typeMap.set(t.type, tb);
    for (const p of t.peaks) peakNames.add(p.name.trim().toLowerCase());
  }

  return {
    years,
    year,
    totals,
    byMonth: months,
    byYear,
    byType: [...typeMap.values()].sort((a, b) => b.count - a.count),
    difficulty: difficultyDistribution(scoped),
    highest: highestPoint(scoped),
    peakCount: peakNames.size,
  };
}
