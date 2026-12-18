/**
 * Filter des Huettenkatalogs aus URL-Parametern (`/huts?...`). Rein, client- und serverseitig nutzbar.
 * Besucht/Einkehr/Saison beziehen sich auf die EIGENEN Besuche des Nutzers.
 */
import { BOOKING_KINDS, type BookingKind, type HutView } from "./hut-utils";
import { HUT_STAY_KINDS, SEASONS, type HutStayKind, type Season } from "./types";

/** Standard ohne URL-Parameter: nur besuchte Huetten. "all" ist die explizite Wahl "besucht und unbesucht". */
export const HUT_VISITED_DEFAULT = "yes";

export interface HutFilters {
  /** Namenssuche (ohne Umlaut-/Akzentempfindlichkeit). */
  q?: string;
  /** Immer gesetzt; fehlt der Parameter in der URL, gilt HUT_VISITED_DEFAULT. */
  visited: "yes" | "no" | "all";
  /** Es gibt einen eigenen Besuch dieser Art (Uebernachtung/Einkehr). */
  kind?: HutStayKind;
  /** Es gibt einen eigenen Besuch in dieser Saison. */
  season?: Season;
  range?: string;
  selfCatering?: "yes" | "no";
  booking?: BookingKind;
  /** Teil des Vereins-/Betreibernamens. */
  club?: string;
  page?: number;
}

type Params = URLSearchParams | Record<string, string | string[] | undefined>;

function get(params: Params, key: string): string | undefined {
  if (params instanceof URLSearchParams) return params.get(key) ?? undefined;
  const v = params[key];
  return Array.isArray(v) ? v[0] : v;
}

/** Unbekannte/ungueltige Werte werden ignoriert (fehlt visited, gilt der Standard "nur besucht"). */
export function parseHutFilters(params: Params): HutFilters {
  const f: HutFilters = { visited: HUT_VISITED_DEFAULT };
  const q = get(params, "q")?.trim();
  if (q) f.q = q.slice(0, 100);
  const visited = get(params, "visited");
  if (visited === "yes" || visited === "no" || visited === "all") f.visited = visited;
  const kind = get(params, "kind");
  if ((HUT_STAY_KINDS as readonly string[]).includes(kind ?? "")) f.kind = kind as HutStayKind;
  const season = get(params, "season");
  if ((SEASONS as readonly string[]).includes(season ?? "")) f.season = season as Season;
  const range = get(params, "range")?.trim();
  if (range) f.range = range.slice(0, 100);
  const sc = get(params, "sc");
  if (sc === "yes" || sc === "no") f.selfCatering = sc;
  const booking = get(params, "booking");
  if ((BOOKING_KINDS as readonly string[]).includes(booking ?? "")) f.booking = booking as BookingKind;
  const club = get(params, "club")?.trim();
  if (club) f.club = club.slice(0, 100);
  const page = Number(get(params, "page"));
  if (Number.isInteger(page) && page > 1 && page < 10_000) f.page = page;
  return f;
}

export function hutFiltersToSearchParams(f: HutFilters): URLSearchParams {
  const p = new URLSearchParams();
  if (f.q) p.set("q", f.q);
  // Standard wird nicht in die URL geschrieben; "no" und "all" bleiben sichtbar
  if (f.visited !== HUT_VISITED_DEFAULT) p.set("visited", f.visited);
  if (f.kind) p.set("kind", f.kind);
  if (f.season) p.set("season", f.season);
  if (f.range) p.set("range", f.range);
  if (f.selfCatering) p.set("sc", f.selfCatering);
  if (f.booking) p.set("booking", f.booking);
  if (f.club) p.set("club", f.club);
  if (f.page) p.set("page", String(f.page));
  return p;
}

/** Eigene Besuche je Huette (Art und Saison genuegen fuer die Filter). */
export type OwnVisitIndex = ReadonlyMap<string, readonly { kind: HutStayKind; season: Season | null }[]>;

/** Vereinfachter Vergleichstext (klein, ohne Akzente, ae/oe/ue -> a/o/u) fuer die Namenssuche. */
function fold(s: string): string {
  return s
    .toLowerCase()
    .replace(/ß/g, "ss")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/([aou])e/g, "$1");
}

export function matchesHutFilters(hut: HutView, f: HutFilters, own: OwnVisitIndex, foldedQ?: string): boolean {
  const visits = own.get(hut.ref) ?? [];
  if (f.visited === "yes" && visits.length === 0) return false;
  if (f.visited === "no" && visits.length > 0) return false;
  // "all": keine Einschraenkung
  if (f.kind || f.season) {
    if (!visits.some((v) => (!f.kind || v.kind === f.kind) && (!f.season || v.season === f.season))) return false;
  }
  if (f.range && hut.range !== f.range) return false;
  if (f.selfCatering === "yes" && hut.selfCatering !== true) return false;
  if (f.selfCatering === "no" && hut.selfCatering !== false) return false;
  if (f.booking && hut.booking !== f.booking) return false;
  if (f.club && !fold(hut.club ?? "").includes(fold(f.club))) return false;
  if (foldedQ && !fold(hut.name).includes(foldedQ)) return false;
  return true;
}

export function filterHuts(huts: readonly HutView[], f: HutFilters, own: OwnVisitIndex): HutView[] {
  const q = f.q ? fold(f.q) : undefined;
  return huts.filter((h) => matchesHutFilters(h, f, own, q));
}

export function hasActiveHutFilters(f: HutFilters): boolean {
  // Der Standard "nur besucht" zaehlt nicht als aktiver Filter (Zuruecksetzen fuehrt genau dorthin)
  return Boolean(f.q || f.visited !== HUT_VISITED_DEFAULT || f.kind || f.season || f.range || f.selfCatering || f.booking || f.club);
}

export const HUTS_PAGE_SIZE = 40;
