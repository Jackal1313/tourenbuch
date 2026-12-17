/**
 * Einkehr und Uebernachtung aus dem GPX-Track ableiten (pure Logik, ohne DB).
 *
 * 1. `analyzeTrackStays`: pro Tour und Huette Fakten (Start/Ende an der Huette, laengste Pause).
 *    Rechnet auf den Originalpunkten (mit Zeit), nicht auf dem vereinfachten Track.
 * 2. `buildStaySuggestions`: Fakten mehrerer Touren zu Vorschlaegen zusammenfuehren
 *    (Nacht = Huette + Datum, Tourende und Folgetourstart ergeben nur EINE Nacht), vorhandene
 *    Besuche und abgelehnte Vorschlaege weglassen. Uebernommen wird nichts automatisch.
 *
 * Nachtdatum: Datum des Abends der Uebernachtung (wie `hut_visits.date`). Start an der Huette bei
 * Tourtag D = Nacht D-1, Ende an der Huette am letzten Tourtag E = Nacht E.
 */
import { addDays, berlinDate } from "./dates";
import { haversine } from "./gpx/geo";
import type { HutStayKind } from "./types";

/** Huette gilt als erreicht, wenn der Track naeher als das kommt (m). */
export const STAY_ENTER_M = 100;
/** Pause endet erst, wenn der Track weiter weg ist (Hysterese gegen GPS-Rauschen). */
export const STAY_EXIT_M = 150;
/** Erster/letzter Trackpunkt gilt als "an der Huette" bis zu diesem Abstand (m). */
export const ENDPOINT_M = 150;
/** Mindestdauer einer Einkehr (s). */
export const MIN_PAUSE_S = 15 * 60;
/** Zwei Aufenthalte an derselben Huette mit hoechstens dieser Luecke gelten als eine Pause (s). */
export const MAX_GAP_S = 5 * 60;
/** Schneller als das (m/s) ist ein einzelner Punkt ein GPS-Sprung. */
export const MAX_SPEED_MS = 12;
/** Aufenthalt ueber Mitternacht mindestens so lang (s) = Uebernachtung im Track. */
export const OVERNIGHT_DWELL_S = 6 * 3600;

export interface StayPoint {
  lat: number;
  lon: number;
  /** epoch ms */
  time?: number;
}

export interface StayHut {
  ref: string;
  lat: number;
  lon: number;
}

export interface HutStayFact {
  ref: string;
  /** Kleinster Abstand Track-Huette (m). */
  minDistM: number;
  atStart: boolean;
  atEnd: boolean;
  /** Laengste Pause mitten in der Tour (s), nur wenn >= MIN_PAUSE_S und Zeitstempel vorhanden. */
  dwellS: number | null;
  firstAt: number | null;
  lastAt: number | null;
}

function speed(a: StayPoint, b: StayPoint): number {
  const d = haversine(a, b);
  const dt = ((b.time ?? 0) - (a.time ?? 0)) / 1000;
  if (dt <= 0) return d > 30 ? Infinity : 0;
  return d / dt;
}

/** Einzelne GPS-Spruenge (Punkt weit weg, Nachbarn wieder konsistent) entfernen. Ohne Zeitstempel unveraendert. */
export function removeJumps(points: StayPoint[]): StayPoint[] {
  const n = points.length;
  if (n < 3 || points.some((p) => p.time === undefined)) return points;
  const bad = new Set<number>();
  for (let i = 0; i < n; i++) {
    const prev = points[i - 1];
    const next = points[i + 1];
    const p = points[i]!;
    if (prev && next) {
      if (speed(prev, p) > MAX_SPEED_MS && speed(p, next) > MAX_SPEED_MS && speed(prev, next) <= MAX_SPEED_MS) bad.add(i);
    } else if (!prev && next) {
      const next2 = points[i + 2];
      if (speed(p, next) > MAX_SPEED_MS && (!next2 || speed(next, next2) <= MAX_SPEED_MS)) bad.add(i);
    } else if (prev && !next) {
      const prev2 = points[i - 2];
      if (speed(prev, p) > MAX_SPEED_MS && (!prev2 || speed(prev2, prev) <= MAX_SPEED_MS)) bad.add(i);
    }
  }
  return bad.size ? points.filter((_, i) => !bad.has(i)) : points;
}

/** Fakten je Huette; nur Huetten mit Track <= 100 m oder Start/Ende <= 150 m. */
export function analyzeTrackStays(raw: readonly StayPoint[], huts: readonly StayHut[]): HutStayFact[] {
  const pts = removeJumps(raw.filter((p) => Number.isFinite(p.lat) && Number.isFinite(p.lon)));
  const n = pts.length;
  if (n < 2) return [];
  const hasTime = pts.every((p) => p.time !== undefined);
  const facts: HutStayFact[] = [];
  for (const hut of huts) {
    const d = new Array<number>(n);
    let min = Infinity;
    for (let i = 0; i < n; i++) {
      d[i] = haversine(pts[i]!, hut);
      if (d[i]! < min) min = d[i]!;
    }
    const atStart = d[0]! <= ENDPOINT_M;
    const atEnd = d[n - 1]! <= ENDPOINT_M;
    if (min > STAY_ENTER_M && !atStart && !atEnd) continue;

    let dwellS: number | null = null;
    let firstAt: number | null = null;
    let lastAt: number | null = null;
    if (hasTime) {
      const runs: [number, number][] = [];
      let s = -1;
      for (let i = 0; i < n; i++) {
        const inside = s >= 0 ? d[i]! <= STAY_EXIT_M : d[i]! <= STAY_ENTER_M;
        if (inside && s < 0) s = i;
        else if (!inside && s >= 0) {
          runs.push([s, i - 1]);
          s = -1;
        }
      }
      if (s >= 0) runs.push([s, n - 1]);
      // Luecken <= MAX_GAP_S zusammenfassen (Ausreisser, Auto-Pause)
      const merged: [number, number][] = [];
      for (const r of runs) {
        const last = merged[merged.length - 1];
        if (last && pts[r[0]]!.time! - pts[last[1]]!.time! <= MAX_GAP_S * 1000) last[1] = r[1];
        else merged.push([...r]);
      }
      // Lauf am Start/Ende ist Start/Ende, keine Einkehr
      for (const r of merged) {
        if (r[0] === 0 || r[1] === n - 1) continue;
        const t0 = pts[r[0]]!.time!;
        const t1 = pts[r[1]]!.time!;
        const dur = Math.round((t1 - t0) / 1000);
        if (dur >= MIN_PAUSE_S && (dwellS === null || dur > dwellS)) {
          dwellS = dur;
          firstAt = t0;
          lastAt = t1;
        }
      }
    }
    facts.push({ ref: hut.ref, minDistM: Math.round(min), atStart, atEnd, dwellS, firstAt, lastAt });
  }
  return facts;
}

// ---------------------------------------------------------------------------
// Vorschlaege ueber mehrere Touren
// ---------------------------------------------------------------------------

export interface TourStayInput {
  tourId: string;
  title: string;
  date: string | null;
  endDate: string | null;
  /** Startzeit (epoch ms), falls `date` fehlt. */
  startedAt: number | null;
  facts: Pick<HutStayFact, "ref" | "atStart" | "atEnd" | "dwellS" | "firstAt" | "lastAt">[];
}

export interface ExistingVisit {
  hutRef: string;
  date: string | null;
  nights: number;
}

export interface StaySuggestion {
  /** `kind|hutRef|date` */
  key: string;
  hutRef: string;
  kind: HutStayKind;
  /** Bei Uebernachtung: erste Nacht. */
  date: string;
  nights: number;
  confidence: "high" | "low";
  reasons: string[];
  /** Tour, an der der Besuch haengt. */
  tourId: string;
  tours: { id: string; title: string; date: string | null }[];
}

export const stayKey = (kind: HutStayKind, hutRef: string, date: string) => `${kind}|${hutRef}|${date}`;

const fmtTime = (ms: number) =>
  new Intl.DateTimeFormat("de-DE", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit" }).format(new Date(ms));

export interface StayDefaults {
  kind: HutStayKind;
  /** ISO-Datum oder null (= Tourdatum bzw. leer, wenn die Tour keins hat). */
  date: string | null;
  hint: string;
}

/**
 * Vorbelegung fuer Art/Datum einer Huette am Track aus den gespeicherten Fakten einer EINZELNEN Tour
 * (nur Vorschlag, nichts wird automatisch uebernommen). Ende an der Huette = Nacht am Endtag,
 * Start = Nacht am Vortag, sonst Pause = Einkehr am Tag der Pause.
 */
export function stayDefaults(
  fact: Pick<HutStayFact, "atStart" | "atEnd" | "dwellS" | "firstAt">,
  tour: { date: string | null; endDate: string | null },
): StayDefaults {
  const end = tour.endDate ?? tour.date;
  if (fact.atEnd) {
    return { kind: "overnight", date: end, hint: fact.atStart ? "Tour startet und endet an der Hütte." : "Tour endet an der Hütte." };
  }
  if (fact.atStart) {
    return { kind: "overnight", date: tour.date ? addDays(tour.date, -1) : null, hint: "Tour startet an der Hütte (Anreise am Vortag?)." };
  }
  if (fact.dwellS && fact.firstAt != null) {
    return { kind: "stop", date: berlinDate(new Date(fact.firstAt)), hint: `Pause von ${Math.round(fact.dwellS / 60)} min.` };
  }
  return { kind: "stop", date: tour.date, hint: "" };
}

interface NightSource {
  tour: TourStayInput;
  role: "start" | "end" | "dwell";
  multiDay: boolean;
}

export function buildStaySuggestions(
  tours: readonly TourStayInput[],
  visits: readonly ExistingVisit[],
  dismissed: ReadonlySet<string> = new Set(),
): StaySuggestion[] {
  const covered = (ref: string, date: string) =>
    visits.some((v) => {
      if (v.hutRef !== ref || !v.date) return false;
      const span = Math.max(1, v.nights);
      for (let i = 0; i < span; i++) if (addDays(v.date, i) === date) return true;
      return false;
    });

  const rawNights = new Set<string>(); // ref|date, vor Filtern
  const nights = new Map<string, { ref: string; date: string; sources: NightSource[] }>();
  const stops = new Map<string, { ref: string; date: string; tour: TourStayInput; dwellS: number; firstAt: number; lastAt: number }>();

  const addNight = (ref: string, date: string, src: NightSource) => {
    rawNights.add(`${ref}|${date}`);
    if (covered(ref, date) || dismissed.has(stayKey("overnight", ref, date))) return;
    const k = `${ref}|${date}`;
    const cur = nights.get(k);
    if (cur) cur.sources.push(src);
    else nights.set(k, { ref, date, sources: [src] });
  };

  for (const tour of tours) {
    const d = tour.date ?? (tour.startedAt != null ? berlinDate(new Date(tour.startedAt)) : null);
    if (!d) continue;
    const e = tour.endDate && tour.endDate > d ? tour.endDate : d;
    const multiDay = e > d;
    for (const f of tour.facts) {
      if (f.atStart) addNight(f.ref, addDays(d, -1), { tour, role: "start", multiDay });
      if (f.atEnd) addNight(f.ref, e, { tour, role: "end", multiDay });
      if (f.dwellS && f.firstAt != null && f.lastAt != null) {
        const fd = berlinDate(new Date(f.firstAt));
        if (f.dwellS >= OVERNIGHT_DWELL_S && fd !== berlinDate(new Date(f.lastAt))) {
          addNight(f.ref, fd, { tour, role: "dwell", multiDay });
        } else {
          const k = `${f.ref}|${fd}`;
          const cur = stops.get(k);
          if (!cur || f.dwellS > cur.dwellS) stops.set(k, { ref: f.ref, date: fd, tour, dwellS: f.dwellS, firstAt: f.firstAt, lastAt: f.lastAt });
        }
      }
    }
  }

  const out: StaySuggestion[] = [];

  // Folgenaechte an derselben Huette zusammenfassen
  const byHut = new Map<string, { ref: string; date: string; sources: NightSource[] }[]>();
  for (const n of nights.values()) byHut.set(n.ref, [...(byHut.get(n.ref) ?? []), n]);
  for (const [ref, list] of byHut) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    let group: typeof list = [];
    const flush = () => {
      if (!group.length) return;
      const sources = group.flatMap((g) => g.sources);
      const distinct = new Map(sources.map((s) => [s.tour.tourId, s.tour]));
      const high = sources.some((s) => s.role === "dwell" || s.multiDay) || distinct.size >= 2;
      const reasons = [
        ...new Set(
          sources.map((s) =>
            s.role === "dwell"
              ? "Der Track bleibt über Nacht an der Hütte."
              : s.role === "end"
                ? `„${s.tour.title}“ endet an der Hütte.`
                : `„${s.tour.title}“ startet an der Hütte (Anreise am Vortag?).`,
          ),
        ),
      ];
      const primary = (sources.find((s) => s.role === "end") ?? sources[0]!).tour;
      const date = group[0]!.date;
      out.push({
        key: stayKey("overnight", ref, date),
        hutRef: ref,
        kind: "overnight",
        date,
        nights: group.length,
        confidence: high ? "high" : "low",
        reasons,
        tourId: primary.tourId,
        tours: [...distinct.values()].map((t) => ({ id: t.tourId, title: t.title, date: t.date })),
      });
      group = [];
    };
    for (const n of list) {
      if (group.length && addDays(group[group.length - 1]!.date, 1) !== n.date) flush();
      group.push(n);
    }
    flush();
  }

  for (const s of stops.values()) {
    if (covered(s.ref, s.date) || dismissed.has(stayKey("stop", s.ref, s.date))) continue;
    if (rawNights.has(`${s.ref}|${s.date}`) || rawNights.has(`${s.ref}|${addDays(s.date, -1)}`)) continue;
    const min = Math.round(s.dwellS / 60);
    out.push({
      key: stayKey("stop", s.ref, s.date),
      hutRef: s.ref,
      kind: "stop",
      date: s.date,
      nights: 0,
      confidence: min >= 30 ? "high" : "low",
      reasons: [`Pause von ${min} min (${fmtTime(s.firstAt)}–${fmtTime(s.lastAt)} Uhr).`],
      tourId: s.tour.tourId,
      tours: [{ id: s.tour.tourId, title: s.tour.title, date: s.tour.date }],
    });
  }

  return out.sort((a, b) => b.date.localeCompare(a.date) || a.hutRef.localeCompare(b.hutRef));
}
