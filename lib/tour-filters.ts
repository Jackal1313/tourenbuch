/**
 * Filter der Tourenliste aus URL-Parametern (Liste und CSV-Export teilen sich diese Logik).
 * Rein, client- und serverseitig nutzbar.
 */
import { SCALES } from "./difficulty";
import { DIFFICULTY_SCALES, TOUR_STATUSES, TOUR_TYPES, type DifficultyScale, type TourStatus, type TourType } from "./types";

export const TOUR_SORTS = ["date_desc", "date_asc"] as const;
export type TourSort = (typeof TOUR_SORTS)[number];

/**
 * Reiter der Tourenseite: `ideas` = eigene Ideen, `done` = eigene gemachte Touren,
 * `shared` = fuer mich lesbare Touren anderer (geteilt, Begleitung, Liste, alle Nutzer).
 */
export const TOUR_TABS = ["ideas", "done", "shared"] as const;
export type TourTab = (typeof TOUR_TABS)[number];

export interface TourFilters {
  /** Reiter; ohne Angabe alle lesbaren Touren (eigene und fremde, Karte/Export). */
  tab?: TourTab;
  status?: TourStatus | TourStatus[];
  /** `true` = nur abgebrochene, `false` = abgebrochene ausblenden, ohne Angabe = alle. */
  aborted?: boolean;
  type?: TourType | TourType[];
  /** Kalenderjahr des Tourdatums. */
  year?: number | number[];
  /** Text in Titel, Notizen, Gipfel- oder Routenname (ILIKE). */
  search?: string;
  /** Besitzer (User-ID). */
  person?: string;
  /** Tourenpartner: `u:<User-ID>` (App-Nutzer) oder `n:<Name>` (Freitext). */
  companion?: string | string[];
  difficultyScale?: DifficultyScale;
  /** Mindestgrad ("ab Grad X") innerhalb von `difficultyScale`. */
  gradeFrom?: string;
  sort?: TourSort;
  limit?: number;
  offset?: number;
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** Alle Werte eines Parameters ohne Komma-Trennung (Namen duerfen Kommas enthalten). */
function getRaw(params: Params, key: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(key);
  const v = params[key];
  return Array.isArray(v) ? v : v ? [v] : [];
}

function getAll(params: Params, key: string): string[] {
  if (params instanceof URLSearchParams) return params.getAll(key).flatMap((v) => v.split(","));
  const v = params[key];
  return (Array.isArray(v) ? v : v ? [v] : []).flatMap((x) => x.split(","));
}

/** Unbekannte/ungueltige Werte werden ignoriert (nie ein Fehler). */
export function parseTourFilters(params: Params): TourFilters {
  const f: TourFilters = {};
  const tab = get(params, "tab");
  if (tab && (TOUR_TABS as readonly string[]).includes(tab)) f.tab = tab as TourTab;
  const aborted = get(params, "aborted");
  if (aborted === "1") f.aborted = true;
  else if (aborted === "0") f.aborted = false;

  const status = getAll(params, "status").filter((s): s is TourStatus => (TOUR_STATUSES as readonly string[]).includes(s));
  if (status.length) f.status = status;
  const type = getAll(params, "type").filter((s): s is TourType => (TOUR_TYPES as readonly string[]).includes(s));
  if (type.length) f.type = type;

  const years = [...new Set(getAll(params, "year").map(Number))].filter((y) => Number.isInteger(y) && y >= 1900 && y <= 2200);
  if (years.length) f.year = years;

  const q = get(params, "q")?.trim();
  if (q) f.search = q.slice(0, 100);

  const person = get(params, "person")?.trim();
  if (person && person.length <= 100) f.person = person;

  const companions = [...new Set(getRaw(params, "with").map((c) => c.trim()))].filter((c) => c.length <= 110 && /^[un]:./.test(c)).slice(0, 20);
  if (companions.length) f.companion = companions;

  const scale = get(params, "scale");
  if (scale && (DIFFICULTY_SCALES as readonly string[]).includes(scale)) {
    f.difficultyScale = scale as DifficultyScale;
    const grade = get(params, "grade");
    if (grade && SCALES[f.difficultyScale].grades.includes(grade)) f.gradeFrom = grade;
  }

  if (get(params, "sort") === "date_asc") f.sort = "date_asc";
  return f;
}

/** Filter -> Query-String (nur gesetzte Werte), Gegenstueck zu `parseTourFilters`. */
export function tourFiltersToSearchParams(f: TourFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.tab) p.set("tab", f.tab);
  if (f.aborted !== undefined) p.set("aborted", f.aborted ? "1" : "0");
  for (const s of f.status ? [f.status].flat() : []) p.append("status", s);
  for (const t of f.type ? [f.type].flat() : []) p.append("type", t);
  for (const y of f.year ? [f.year].flat() : []) p.append("year", String(y));
  if (f.search) p.set("q", f.search);
  if (f.person) p.set("person", f.person);
  for (const c of f.companion ? [f.companion].flat() : []) p.append("with", c);
  if (f.difficultyScale) {
    p.set("scale", f.difficultyScale);
    if (f.gradeFrom) p.set("grade", f.gradeFrom);
  }
  if (f.sort && f.sort !== "date_desc") p.set("sort", f.sort);
  return p;
}

/** Grade ab `gradeFrom` (inklusive) aufwaerts; fuer Freitext-Skala exakter Treffer. */
export function gradesFrom(scale: DifficultyScale, gradeFrom: string): string[] {
  const grades = SCALES[scale].grades;
  const i = grades.indexOf(gradeFrom);
  return i < 0 ? [gradeFrom] : grades.slice(i);
}
