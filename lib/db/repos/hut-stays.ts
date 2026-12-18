/**
 * Einkehr-/Uebernachtungsvorschlaege aus dem GPX-Track (`tour_track_huts`): Vorschlaege berechnen,
 * nach Bestaetigung als Huettenbesuche eintragen oder dauerhaft ausblenden (`hut_stay_dismissals`).
 * Reine Logik: `lib/hut-stays.ts`. Es wird nichts ohne Bestaetigung des Nutzers angelegt.
 */
import "server-only";
import { and, asc, eq, inArray, or, isNotNull } from "drizzle-orm";
import { tourOwnedBy } from "../../authz";
import { addDays, isIsoDate } from "../../dates";
import { MAX_NIGHTS } from "../../hut-visits";
import { buildStaySuggestions, stayKey, type ExistingVisit, type StaySuggestion, type TourStayInput } from "../../hut-stays";
import { suggestSeason } from "../../hut-utils";
import { getCatalogHut } from "../../huts";
import { HUT_STAY_KINDS, type HutRef, type HutStayKind } from "../../types";
import { db } from "../index";
import { hutStayDismissals, hutVisits, tourHuts, tours, tourTrackHuts } from "../schema";
import { lockCustomHutRefs, resolveHutNames } from "./huts";
import { visitNights } from "./tour-huts";

type Reader = Pick<typeof db, "select">;

export interface StaySuggestionView extends StaySuggestion {
  hutName: string;
  hutEle: number | null;
}

const MAX_PICKS = 40;

interface TourMeta {
  id: string;
  type: string;
}

/**
 * Vorschlaege ohne Namen; zusaetzlich Tourart je Tour (fuer die Saison) und die Menge der Dismissal-Schluessel
 * (`stayKey` je Nacht bzw. Einkehr). Mit `ignoreDismissals` werden auch abgelehnte Vorschlaege geliefert.
 */
async function computeStaySuggestions(
  userId: string,
  tx: Reader = db,
  opts: { ignoreDismissals?: boolean } = {},
): Promise<{ suggestions: StaySuggestion[]; tourMeta: Map<string, TourMeta>; dismissed: Set<string> }> {
  const rows = await tx
    .select({
      id: tours.id,
      title: tours.title,
      type: tours.type,
      date: tours.date,
      endDate: tours.endDate,
      startedAt: tours.startedAt,
      hutRef: tourTrackHuts.hutRef,
      atStart: tourTrackHuts.atStart,
      atEnd: tourTrackHuts.atEnd,
      dwellS: tourTrackHuts.dwellS,
      firstAt: tourTrackHuts.firstAt,
      lastAt: tourTrackHuts.lastAt,
    })
    .from(tours)
    .innerJoin(tourTrackHuts, eq(tourTrackHuts.tourId, tours.id))
    .where(
      and(
        tourOwnedBy(userId),
        eq(tours.status, "done"),
        eq(tours.hutSuggestionsDismissed, false),
        or(eq(tourTrackHuts.atStart, true), eq(tourTrackHuts.atEnd, true), isNotNull(tourTrackHuts.dwellS)),
      ),
    )
    .orderBy(asc(tours.id), asc(tourTrackHuts.sortOrder));
  const tourMeta = new Map<string, TourMeta>();
  if (!rows.length) return { suggestions: [], tourMeta, dismissed: new Set() };

  const inputs = new Map<string, TourStayInput>();
  for (const r of rows) {
    let t = inputs.get(r.id);
    if (!t) {
      inputs.set(
        r.id,
        (t = { tourId: r.id, title: r.title, date: r.date, endDate: r.endDate, startedAt: r.startedAt ? r.startedAt.getTime() : null, facts: [] }),
      );
      tourMeta.set(r.id, { id: r.id, type: r.type });
    }
    t.facts.push({
      ref: r.hutRef,
      atStart: r.atStart,
      atEnd: r.atEnd,
      dwellS: r.dwellS,
      firstAt: r.firstAt ? r.firstAt.getTime() : null,
      lastAt: r.lastAt ? r.lastAt.getTime() : null,
    });
  }

  const [visitRows, dismissalRows] = await Promise.all([
    tx.select({ hutRef: hutVisits.hutRef, date: hutVisits.date, nights: hutVisits.nights }).from(hutVisits).where(eq(hutVisits.userId, userId)),
    tx
      .select({ hutRef: hutStayDismissals.hutRef, date: hutStayDismissals.date, kind: hutStayDismissals.kind })
      .from(hutStayDismissals)
      .where(eq(hutStayDismissals.userId, userId)),
  ]);
  const visits: ExistingVisit[] = visitRows.map((v) => ({ hutRef: v.hutRef, date: v.date, nights: v.nights }));
  const dismissed = new Set(dismissalRows.map((d) => stayKey(d.kind, d.hutRef, d.date)));
  const suggestions = buildStaySuggestions([...inputs.values()], visits, opts.ignoreDismissals ? new Set() : dismissed);
  return { suggestions, tourMeta, dismissed };
}

/** Namen anreichern; Eintraege ohne Huette (z. B. geloeschte eigene) entfallen. */
async function withHutNames(userId: string, suggestions: readonly StaySuggestion[]): Promise<StaySuggestionView[]> {
  if (!suggestions.length) return [];
  const names = await resolveHutNames(userId, suggestions.map((s) => s.hutRef));
  const out: StaySuggestionView[] = [];
  for (const s of suggestions) {
    const hutName = names.get(s.hutRef);
    if (!hutName) continue; // Eintrag existiert nicht mehr (z. B. geloeschte eigene Huette)
    out.push({ ...s, hutName, hutEle: getCatalogHut(s.hutRef)?.ele ?? null });
  }
  return out;
}

/** Dismissal-Zeilen eines Vorschlags: je Nacht bzw. Einkehr eine. */
function dismissalSpan(s: StaySuggestion) {
  return Array.from({ length: s.kind === "overnight" ? Math.max(1, s.nights) : 1 }, (_, i) => ({ date: addDays(s.date, i), kind: s.kind }));
}

/** Offene Vorschlaege fuer Einkehr/Uebernachtung aus den Tracks eigener, gemachter Touren. */
export async function listStaySuggestions(userId: string): Promise<StaySuggestionView[]> {
  const { suggestions } = await computeStaySuggestions(userId);
  return withHutNames(userId, suggestions);
}

/** Wegen eines Dismissals ausgeblendete Vorschlaege (Uebernachtung: mindestens eine Nacht abgelehnt). */
export async function listDismissedStaySuggestions(userId: string): Promise<StaySuggestionView[]> {
  const { suggestions, dismissed } = await computeStaySuggestions(userId, db, { ignoreDismissals: true });
  const hit = suggestions.filter((s) => dismissalSpan(s).some((d) => dismissed.has(stayKey(d.kind, s.hutRef, d.date))));
  return withHutNames(userId, hit);
}

export type StayAcceptResult =
  | { ok: true; visits: number }
  | { ok: false; error: "not_found" | "nothing_selected" | "invalid" | "not_available" };

export interface StayPick {
  key: string;
  kind: HutStayKind;
  date: string | null;
  nights: number | null;
}

/**
 * Vorschlaege uebernehmen: je Pick ein Besuch (Huettenbuch) und, falls noch nicht vorhanden, die Huette an
 * der Tour. Schon vorhandene Besuche derselben Huette am selben Tag werden uebersprungen (idempotent).
 */
export async function acceptStaySuggestions(userId: string, picks: readonly StayPick[]): Promise<StayAcceptResult> {
  if (picks.length === 0) return { ok: false, error: "nothing_selected" };
  if (picks.length > MAX_PICKS || picks.some((p) => !HUT_STAY_KINDS.includes(p.kind))) return { ok: false, error: "invalid" };
  if (new Set(picks.map((p) => p.key)).size !== picks.length) return { ok: false, error: "invalid" };
  return db.transaction(async (tx) => {
    const { suggestions, tourMeta } = await computeStaySuggestions(userId, tx);
    if (!suggestions.length) return { ok: false, error: "not_available" } as const;
    const byKey = new Map(suggestions.map((s) => [s.key, s]));
    const chosen = picks.map((p) => ({ p, s: byKey.get(p.key) }));
    if (chosen.some((c) => !c.s)) return { ok: false, error: "invalid" } as const;

    await lockCustomHutRefs(tx, chosen.map((c) => c.s!.hutRef));
    const own = await tx
      .select({ hutRef: hutVisits.hutRef, date: hutVisits.date })
      .from(hutVisits)
      .where(and(eq(hutVisits.userId, userId), inArray(hutVisits.hutRef, [...new Set(chosen.map((c) => c.s!.hutRef as HutRef))])));
    const have = new Set(own.map((v) => `${v.hutRef}|${v.date ?? ""}`));
    const tourHutKeys = new Map<string, { has: Set<string>; next: number }>();
    let visits = 0;
    for (const { p, s } of chosen) {
      const sug = s!;
      const date = p.date && isIsoDate(p.date) ? p.date : sug.date;
      const nights = visitNights(p.kind, p.nights ?? sug.nights);
      const hutRef = sug.hutRef as HutRef;
      const dayKey = `${hutRef}|${date}`;
      if (!have.has(dayKey)) {
        await tx.insert(hutVisits).values({
          userId,
          hutRef,
          tourId: sug.tourId,
          date,
          kind: p.kind,
          nights: Math.min(nights, MAX_NIGHTS),
          season: suggestSeason(date, tourMeta.get(sug.tourId)?.type),
        });
        have.add(dayKey);
        visits++;
      }
      let th = tourHutKeys.get(sug.tourId);
      if (!th) {
        const existing = await tx.select({ hutRef: tourHuts.hutRef, sortOrder: tourHuts.sortOrder }).from(tourHuts).where(eq(tourHuts.tourId, sug.tourId));
        th = { has: new Set(existing.map((e) => e.hutRef as string)), next: existing.reduce((m, e) => Math.max(m, e.sortOrder + 1), 0) };
        tourHutKeys.set(sug.tourId, th);
      }
      if (!th.has.has(hutRef)) {
        await tx.insert(tourHuts).values({ tourId: sug.tourId, hutRef, kind: p.kind, sortOrder: th.next++ });
        th.has.add(hutRef);
      }
    }
    return { ok: true, visits } as const;
  });
}

/** Vorschlaege dauerhaft ausblenden (je Nacht bzw. Einkehr eine Zeile). Rueckgabe: Anzahl ausgeblendeter Vorschlaege. */
export async function dismissStaySuggestions(userId: string, keys: readonly string[]): Promise<number> {
  const wanted = new Set(keys);
  if (!wanted.size || wanted.size > MAX_PICKS) return 0;
  const { suggestions } = await computeStaySuggestions(userId);
  const hit = suggestions.filter((s) => wanted.has(s.key));
  const values = hit.flatMap((s) => dismissalSpan(s).map((d) => ({ userId, hutRef: s.hutRef as HutRef, date: d.date, kind: d.kind })));
  if (values.length) await db.insert(hutStayDismissals).values(values).onConflictDoNothing();
  return hit.length;
}

/** Abgelehnte Vorschlaege wiederherstellen (Dismissal-Zeilen loeschen). Rueckgabe: Anzahl wiederhergestellter Vorschlaege. */
export async function restoreStaySuggestions(userId: string, keys: readonly string[]): Promise<number> {
  const wanted = new Set(keys);
  if (!wanted.size || wanted.size > MAX_PICKS) return 0;
  const hit = (await listDismissedStaySuggestions(userId)).filter((s) => wanted.has(s.key));
  for (const s of hit) {
    for (const d of dismissalSpan(s)) {
      await db
        .delete(hutStayDismissals)
        .where(
          and(
            eq(hutStayDismissals.userId, userId),
            eq(hutStayDismissals.hutRef, s.hutRef as HutRef),
            eq(hutStayDismissals.date, d.date),
            eq(hutStayDismissals.kind, d.kind),
          ),
        );
    }
  }
  return hit.length;
}
