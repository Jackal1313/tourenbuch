/**
 * Huetten einer Tour (`tour_huts`) und die daraus entstehenden Besuche (`hut_visits`).
 * Besuche entstehen nur, wenn der Nutzer sie im Tourformular bestaetigt hat (`createVisit`);
 * `syncTourHuts` laeuft innerhalb der Transaktion von `saveTourWithRelations`.
 */
import "server-only";
import { and, asc, count, desc, eq, isNull, lte, notExists, or } from "drizzle-orm";
import { gunzipSync, strFromU8 } from "fflate";
import { tourOwnedBy, tourReadableBy } from "../../authz";
import { isIsoDate } from "../../dates";
import { parseGpx } from "../../gpx";
import { hutSuggestionMode, type HutSuggestionMode } from "../../hut-suggestions";
import { suggestSeason } from "../../hut-utils";
import { getCatalogHut } from "../../huts";
import { analyzeTrackStays, stayDefaults, type StayPoint } from "../../hut-stays";
import { getBlobStore } from "../../storage";
import { HUT_STAY_KINDS, type HutRef, type HutStayKind, type LngLat, type TourStatus } from "../../types";
import { db } from "../index";
import { hutVisits, tourHuts, tours, tourTrackHuts } from "../schema";
import { lockCustomHutRefs, resolveHutNames, suggestHutViewsNearTrack } from "./huts";

type Tx = Pick<typeof db, "select" | "insert" | "update" | "delete">;

export interface TourHutWrite {
  hutRef: HutRef;
  kind: HutStayKind;
  /** Tag des Besuchs (Standard: Tourdatum). */
  date: string | null;
  nights: number;
  /** Besuch im Huettenbuch eintragen (bestaetigt im Formular). */
  createVisit: boolean;
}

/** Besuchsdaten einer Tour-Huette: Einkehr = 0 Naechte, Uebernachtung mindestens 1. */
export function visitNights(kind: HutStayKind, nights: number | null | undefined): number {
  return kind === "stop" ? 0 : Math.max(1, Math.round(nights ?? 1));
}

/**
 * Huetten der Tour ersetzen und Besuche abgleichen: bestaetigte Huetten bekommen genau einen eigenen
 * Besuch je Huette und Datum (vorhandene werden aktualisiert, Bewertung/Notizen bleiben); an der Tour
 * haengende Besuche, die nicht mehr gewuenscht sind, werden geloescht, sofern ohne Notiz/Bewertung,
 * sonst nur von der Tour geloest.
 */
export async function syncTourHuts(
  tx: Tx,
  userId: string,
  tourId: string,
  ctx: { type: string; date: string | null },
  huts: readonly TourHutWrite[],
): Promise<void> {
  const seen = new Set<string>();
  const wanted = huts.filter((h) => {
    const key = `${h.hutRef}|${h.date ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  await tx.delete(tourHuts).where(eq(tourHuts.tourId, tourId));
  if (wanted.length) {
    await tx.insert(tourHuts).values(wanted.map((h, i) => ({ tourId, hutRef: h.hutRef, kind: h.kind, sortOrder: i })));
  }

  const existing = await tx
    .select()
    .from(hutVisits)
    .where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)));
  const used = new Set<string>();
  // Eigene Huetten gegen paralleles Loeschen sperren (deleteCustomHut)
  await lockCustomHutRefs(tx, wanted.filter((x) => x.createVisit).map((x) => x.hutRef));
  for (const h of wanted.filter((x) => x.createVisit)) {
    const date = h.date ?? ctx.date;
    const match =
      existing.find((v) => !used.has(v.id) && v.hutRef === h.hutRef && (v.date ?? null) === date) ??
      existing.find((v) => !used.has(v.id) && v.hutRef === h.hutRef);
    const nights = visitNights(h.kind, h.nights);
    if (match) {
      used.add(match.id);
      await tx
        .update(hutVisits)
        .set({
          date,
          kind: h.kind,
          nights,
          season: match.season ?? suggestSeason(date, ctx.type),
          winterraum: h.kind === "overnight" ? match.winterraum : false,
        })
        .where(eq(hutVisits.id, match.id));
    } else {
      await tx.insert(hutVisits).values({
        userId,
        hutRef: h.hutRef,
        tourId,
        date,
        kind: h.kind,
        nights,
        season: suggestSeason(date, ctx.type),
      });
    }
  }
  for (const v of existing.filter((x) => !used.has(x.id))) {
    if (!v.notes && v.rating == null) await tx.delete(hutVisits).where(eq(hutVisits.id, v.id));
    else await tx.update(hutVisits).set({ tourId: null }).where(eq(hutVisits.id, v.id));
  }
}

export interface TourHutItem {
  hutRef: HutRef;
  kind: HutStayKind;
  name: string;
  ele: number | null;
}

/** Huetten einer Tour in Tourreihenfolge; leer, wenn die Tour fuer `viewerId` nicht sichtbar ist. */
export async function listTourHuts(viewerId: string, tourId: string): Promise<TourHutItem[]> {
  if (!/^[0-9a-f-]{36}$/i.test(tourId)) return [];
  const rows = await db
    .select({ hutRef: tourHuts.hutRef, kind: tourHuts.kind })
    .from(tourHuts)
    .innerJoin(tours, eq(tours.id, tourHuts.tourId))
    .where(and(eq(tourHuts.tourId, tourId), tourReadableBy(viewerId)))
    .orderBy(asc(tourHuts.sortOrder));
  if (!rows.length) return [];
  const names = await resolveHutNames(viewerId, rows.map((r) => r.hutRef));
  return rows.map((r) => ({
    hutRef: r.hutRef,
    kind: r.kind,
    name: names.get(r.hutRef) ?? r.hutRef,
    ele: getCatalogHut(r.hutRef)?.ele ?? null,
  }));
}

export interface TourHutDraftRow extends TourHutItem {
  date: string | null;
  nights: number;
  createVisit: boolean;
}

/** Startwerte fuer das Tourformular: Huetten mit Datum/Naechten aus vorhandenen eigenen Besuchen. */
export async function listTourHutDrafts(userId: string, tourId: string): Promise<TourHutDraftRow[]> {
  const items = await listTourHuts(userId, tourId);
  if (!items.length) return [];
  const visits = await db
    .select()
    .from(hutVisits)
    .where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)))
    .orderBy(asc(hutVisits.createdAt));
  const used = new Set<string>();
  return items.map((i) => {
    const v = visits.find((x) => !used.has(x.id) && x.hutRef === i.hutRef);
    if (v) used.add(v.id);
    return { ...i, date: v?.date ?? null, nights: v ? v.nights : i.kind === "overnight" ? 1 : 0, createVisit: Boolean(v) };
  });
}

// ---------------------------------------------------------------------------
// Huettenvorschlaege auf der Tourdetailseite (nur Besitzer)
// ---------------------------------------------------------------------------

export interface HutSuggestionItem {
  ref: HutRef;
  name: string;
  ele: number | null;
  /** Nur Modus "confirm": Art laut `tour_huts`. */
  kind?: HutStayKind;
  /** Nur Modus "track": Vorbelegung aus den gespeicherten Track-Fakten (nichts ist vorausgewaehlt). */
  defaultKind?: HutStayKind;
  /** Vorbelegtes Besuchsdatum (ISO); null/fehlt = Tourdatum. */
  defaultDate?: string | null;
  /** Kurzer Hinweis, woraus die Vorbelegung stammt. */
  hint?: string;
}

export interface HutSuggestionData {
  mode: HutSuggestionMode;
  /** Tourdatum als Standard fuer das Besuchsdatum (ISO) oder "". */
  tourDate: string;
  status: TourStatus;
  items: HutSuggestionItem[];
}

const UUID_RE = /^[0-9a-f-]{36}$/i;

async function loadOwnTour(userId: string, tourId: string) {
  if (!UUID_RE.test(tourId)) return null;
  const [t] = await db
    .select()
    .from(tours)
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .limit(1);
  return t ?? null;
}

type OwnTour = NonNullable<Awaited<ReturnType<typeof loadOwnTour>>>;

async function storedTrackHutRefs(tourId: string, tx: Pick<typeof db, "select"> = db) {
  return tx
    .select({
      hutRef: tourTrackHuts.hutRef,
      atStart: tourTrackHuts.atStart,
      atEnd: tourTrackHuts.atEnd,
      dwellS: tourTrackHuts.dwellS,
      firstAt: tourTrackHuts.firstAt,
    })
    .from(tourTrackHuts)
    .where(and(eq(tourTrackHuts.tourId, tourId), trackHutNear()))
    .orderBy(asc(tourTrackHuts.sortOrder));
}

/** Maximaler Abstand Huette-Track fuer Vorschlaege (m). */
export const TRACK_HUT_MAX_DIST_M = 100;

/** Nur Zeilen <= 100 m; `dist_m` null = Altzeile aus der Zeit vor der Spalte (war per Definition <= 100 m). */
const trackHutNear = () => or(isNull(tourTrackHuts.distM), lte(tourTrackHuts.distM, TRACK_HUT_MAX_DIST_M));

/** Maximaler Abstand fuer Kandidaten bei der Auswertung von Start/Ende/Pausen (m). */
const STAY_CANDIDATE_DIST_M = 150;

/**
 * Punkte (mit Zeit) aus dem Original-GPX der Tour. null = es gibt kein Original (kein gpxKey, Blob nicht
 * vorhanden, weniger als 2 Punkte); echte Fehler (DB, Blob-Speicher/S3, Entpacken, Parsen) werfen.
 */
async function loadOriginalPoints(tourId: string): Promise<StayPoint[] | null> {
  const [row] = await db.select({ gpxKey: tours.gpxKey }).from(tours).where(eq(tours.id, tourId)).limit(1);
  if (!row?.gpxKey) return null;
  const bytes = await getBlobStore().get(row.gpxKey);
  if (!bytes) return null;
  const parsed = parseGpx(strFromU8(gunzipSync(bytes)));
  return parsed.points.length >= 2 ? parsed.points.map((p) => ({ lat: p.lat, lon: p.lon, time: p.time })) : null;
}

export interface RefreshTrackHutsOptions {
  /**
   * Ein echter Fehler beim Laden des Original-GPX wirft (vorhandene Zeilen bleiben unveraendert), statt
   * lautlos auf den vereinfachten Track ohne Zeitstempel zurueckzufallen. Fuer Nachlauf/Backfill.
   */
  strict?: boolean;
}

/**
 * Huetten am Track neu berechnen und in `tour_track_huts` ablegen (ersetzt vorhandene Zeilen, setzt
 * `tours.track_huts_at`). Gespeichert wird, was <= 100 m am Track liegt oder wo der Track startet/endet;
 * dazu Pausendauer und -zeiten, soweit das Original-GPX Zeitstempel hat (sonst nur Abstand/Start/Ende
 * aus dem vereinfachten Track). Ohne Track (< 2 Punkte) wird die Liste geleert. Beim Speichern/Import
 * einer Tour und im Nachlauf (`scripts/backfill-track-huts.ts`) aufrufen.
 */
export async function refreshTrackHuts(
  userId: string,
  tourId: string,
  track: readonly LngLat[] | null | undefined,
  points?: StayPoint[],
  opts: RefreshTrackHutsOptions = {},
): Promise<number> {
  const rows: (typeof tourTrackHuts.$inferInsert)[] = [];
  if (track && track.length >= 2) {
    let original: StayPoint[] | null = null;
    if (!(points && points.length >= 2)) {
      try {
        original = await loadOriginalPoints(tourId);
      } catch (err) {
        if (opts.strict) throw err;
        console.warn(`refreshTrackHuts: Original-GPX von Tour ${tourId} nicht lesbar, Fallback auf vereinfachten Track ohne Zeitstempel:`, err instanceof Error ? err.message : err);
      }
    }
    const pts: StayPoint[] = points && points.length >= 2 ? points : (original ?? track.map(([lon, lat]) => ({ lat, lon })));
    const views = await suggestHutViewsNearTrack(userId, pts, STAY_CANDIDATE_DIST_M);
    const seen = new Set<string>();
    const huts = views.filter((v) => (seen.has(v.ref) ? false : (seen.add(v.ref), true))).map((v) => ({ ref: v.ref, lat: v.lat, lon: v.lon }));
    for (const f of analyzeTrackStays(pts, huts)) {
      if (f.minDistM > TRACK_HUT_MAX_DIST_M && !f.atStart && !f.atEnd) continue;
      rows.push({
        tourId,
        hutRef: f.ref as HutRef,
        sortOrder: rows.length,
        distM: Math.round(f.minDistM),
        atStart: f.atStart,
        atEnd: f.atEnd,
        dwellS: f.dwellS,
        firstAt: f.firstAt != null ? new Date(f.firstAt) : null,
        lastAt: f.lastAt != null ? new Date(f.lastAt) : null,
      });
    }
  }
  await db.transaction(async (tx) => {
    await tx.delete(tourTrackHuts).where(eq(tourTrackHuts.tourId, tourId));
    if (rows.length) await tx.insert(tourTrackHuts).values(rows);
    await tx.update(tours).set({ trackHutsAt: new Date() }).where(eq(tours.id, tourId));
  });
  return rows.length;
}

async function computeSuggestions(userId: string, t: OwnTour, tx: Pick<typeof db, "select"> = db): Promise<HutSuggestionData | null> {
  const [rows, visits] = await Promise.all([
    tx.select({ hutRef: tourHuts.hutRef, kind: tourHuts.kind }).from(tourHuts).where(eq(tourHuts.tourId, t.id)).orderBy(asc(tourHuts.sortOrder)),
    tx.select({ hutRef: hutVisits.hutRef }).from(hutVisits).where(and(eq(hutVisits.tourId, t.id), eq(hutVisits.userId, userId))),
  ]);
  const visited = new Set(visits.map((v) => v.hutRef));
  const pending = rows.filter((r) => !visited.has(r.hutRef));
  const mode = hutSuggestionMode({
    userId,
    ownerId: t.ownerId,
    status: t.status,
    hasTrack: Boolean(t.track && t.track.length >= 2),
    hutCount: rows.length,
    unvisitedCount: pending.length,
    dismissed: t.hutSuggestionsDismissed,
  });
  if (!mode) return null;
  const base = { mode, tourDate: t.date ?? "", status: t.status };
  if (mode === "track") {
    if (t.trackHutsAt) {
      const stored = await storedTrackHutRefs(t.id, tx);
      const names = await resolveHutNames(userId, stored.map((r) => r.hutRef));
      const items: HutSuggestionItem[] = stored
        .filter((r) => names.has(r.hutRef))
        .map((r) => {
          const d = stayDefaults({ atStart: r.atStart, atEnd: r.atEnd, dwellS: r.dwellS, firstAt: r.firstAt?.getTime() ?? null }, { date: t.date, endDate: t.endDate });
          return { ref: r.hutRef, name: names.get(r.hutRef)!, ele: getCatalogHut(r.hutRef)?.ele ?? null, defaultKind: d.kind, defaultDate: d.date, hint: d.hint || undefined };
        });
      return items.length ? { ...base, items } : null;
    }
    // Noch nicht gespeichert (Nachlauf offen): aus dem gespeicherten (vereinfachten) Track berechnet.
    const points = t.track!.map(([lon, lat]) => ({ lat, lon }));
    const views = await suggestHutViewsNearTrack(userId, points, 100);
    const seen = new Set<string>();
    const items = views
      .filter((v) => (seen.has(v.ref) ? false : (seen.add(v.ref), true)))
      .map((v) => ({ ref: v.ref, name: v.name, ele: v.ele }));
    return items.length ? { ...base, items } : null;
  }
  const names = await resolveHutNames(userId, pending.map((r) => r.hutRef));
  return {
    ...base,
    items: pending.map((r) => ({ ref: r.hutRef, name: names.get(r.hutRef) ?? r.hutRef, ele: getCatalogHut(r.hutRef)?.ele ?? null, kind: r.kind })),
  };
}

/** Vorschlagskarte fuer die Detailseite; null, wenn nichts vorzuschlagen ist oder `userId` nicht Besitzer ist. */
export async function getHutSuggestions(userId: string, tourId: string): Promise<HutSuggestionData | null> {
  const t = await loadOwnTour(userId, tourId);
  return t ? computeSuggestions(userId, t) : null;
}

export interface HutPick {
  ref: string;
  kind: HutStayKind;
  /** ISO-Datum; leer/ungueltig = Tourdatum. */
  date: string | null;
}

export type HutSuggestionResult =
  | { ok: true; huts: number; visits: number }
  | { ok: false; error: "not_found" | "not_available" | "nothing_selected" | "invalid" };

const MAX_PICKS = 40;

function cleanDate(d: string | null | undefined): string | null {
  return d && isIsoDate(d) ? d : null;
}

/**
 * Track-Vorschlaege uebernehmen: nur Huetten, die jetzt tatsaechlich vorgeschlagen werden, werden
 * als `tour_huts` angelegt; bei gemachten Touren zusaetzlich je ein Besuch (Datum Standard Tourdatum).
 */
export async function acceptTrackHutSuggestions(userId: string, tourId: string, picks: readonly HutPick[]): Promise<HutSuggestionResult> {
  const t = await loadOwnTour(userId, tourId);
  if (!t) return { ok: false, error: "not_found" };
  if (picks.length === 0) return { ok: false, error: "nothing_selected" };
  if (picks.length > MAX_PICKS || picks.some((p) => !HUT_STAY_KINDS.includes(p.kind))) return { ok: false, error: "invalid" };
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(tours).where(eq(tours.id, tourId)).for("update").limit(1);
    if (!cur || cur.ownerId !== userId) return { ok: false, error: "not_found" } as const;
    const data = await computeSuggestions(userId, cur, tx);
    if (!data || data.mode !== "track") return { ok: false, error: "not_available" } as const;
    const allowed = new Set<string>(data.items.map((i) => i.ref));
    const picked = picks.filter((p) => allowed.has(p.ref));
    if (picked.length !== picks.length) return { ok: false, error: "invalid" } as const;
    const createVisit = cur.status === "done";
    const writes: TourHutWrite[] = picked.map((p) => ({
      hutRef: p.ref as HutRef,
      kind: p.kind,
      date: cleanDate(p.date) ?? cur.date,
      nights: visitNights(p.kind, null),
      createVisit,
    }));
    await syncTourHuts(tx, userId, tourId, { type: cur.type, date: cur.date }, writes);
    return { ok: true, huts: writes.length, visits: createVisit ? writes.length : 0 } as const;
  });
}

/** Besuche fuer Huetten der Tour bestaetigen, die noch keinen eigenen Besuch haben (nur gemachte Touren). */
export async function confirmTourHutVisits(userId: string, tourId: string, picks: readonly { ref: string; date: string | null }[]): Promise<HutSuggestionResult> {
  const t = await loadOwnTour(userId, tourId);
  if (!t) return { ok: false, error: "not_found" };
  if (picks.length === 0) return { ok: false, error: "nothing_selected" };
  if (picks.length > MAX_PICKS) return { ok: false, error: "invalid" };
  return db.transaction(async (tx) => {
    const [cur] = await tx.select().from(tours).where(eq(tours.id, tourId)).for("update").limit(1);
    if (!cur || cur.ownerId !== userId) return { ok: false, error: "not_found" } as const;
    const data = await computeSuggestions(userId, cur, tx);
    if (!data || data.mode !== "confirm") return { ok: false, error: "not_available" } as const;
    const kinds = new Map(data.items.map((i) => [i.ref as string, i.kind!]));
    const seen = new Set<string>();
    let visits = 0;
    for (const p of picks) {
      const kind = kinds.get(p.ref);
      if (!kind) return { ok: false, error: "invalid" } as const;
      if (seen.has(p.ref)) continue;
      seen.add(p.ref);
      const date = cleanDate(p.date) ?? cur.date;
      await tx.insert(hutVisits).values({
        userId,
        hutRef: p.ref as HutRef,
        tourId,
        date,
        kind,
        nights: visitNights(kind, null),
        season: suggestSeason(date, cur.type),
      });
      visits++;
    }
    return { ok: true, huts: 0, visits } as const;
  });
}

/** "Keine davon": Vorschlaege dauerhaft ausblenden. */
export async function dismissHutSuggestions(userId: string, tourId: string): Promise<boolean> {
  if (!UUID_RE.test(tourId)) return false;
  const rows = await db
    .update(tours)
    .set({ hutSuggestionsDismissed: true })
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .returning({ id: tours.id });
  return rows.length > 0;
}

export interface OpenHutTour {
  /** "confirm": Huetten der Tour ohne Besuch; "track": Huetten am Track, noch nicht zur Tour hinzugefuegt. */
  mode: HutSuggestionMode;
  id: string;
  title: string;
  date: string | null;
  huts: { ref: HutRef; name: string; ele: number | null; kind: HutStayKind }[];
}

/**
 * Gemachte eigene Touren mit Huetten, fuer die noch kein eigener Besuch (Einkehr/Uebernachtung) eingetragen ist:
 * Modus "confirm" (Huetten der Tour ohne Besuch) und "track" (gespeicherte Huetten am Track, Tour hat noch keine
 * Huetten) wie die Vorschlagskarte; ausgeblendete Touren (`hut_suggestions_dismissed`) fehlen. Neueste Tour zuerst.
 * Mit `includeTrack: false` entfaellt der Modus "track".
 */
export async function listToursWithOpenHuts(userId: string, opts: { includeTrack?: boolean } = {}): Promise<OpenHutTour[]> {
  const rows = await db
    .select({
      id: tours.id,
      title: tours.title,
      date: tours.date,
      hutRef: tourHuts.hutRef,
      kind: tourHuts.kind,
    })
    .from(tours)
    .innerJoin(tourHuts, eq(tourHuts.tourId, tours.id))
    .leftJoin(hutVisits, and(eq(hutVisits.tourId, tours.id), eq(hutVisits.hutRef, tourHuts.hutRef), eq(hutVisits.userId, userId)))
    .where(and(tourOwnedBy(userId), eq(tours.status, "done"), eq(tours.hutSuggestionsDismissed, false), isNull(hutVisits.id)))
    .orderBy(desc(tours.date), asc(tours.id), asc(tourHuts.sortOrder));
  // Track-Fall: gemachte Touren ohne eigene Huetten, aber mit gespeicherten Huetten am Track
  const trackRows =
    opts.includeTrack === false
      ? []
      : await db
          .select({ id: tours.id, title: tours.title, date: tours.date, hutRef: tourTrackHuts.hutRef })
          .from(tours)
          .innerJoin(tourTrackHuts, eq(tourTrackHuts.tourId, tours.id))
          .where(
            and(
              tourOwnedBy(userId),
              eq(tours.status, "done"),
              eq(tours.hutSuggestionsDismissed, false),
              trackHutNear(),
              notExists(db.select({ x: tourHuts.id }).from(tourHuts).where(eq(tourHuts.tourId, tours.id))),
            ),
          )
          .orderBy(desc(tours.date), asc(tours.id), asc(tourTrackHuts.sortOrder));
  if (!rows.length && !trackRows.length) return [];
  const names = await resolveHutNames(userId, [...new Set([...rows, ...trackRows].map((r) => r.hutRef))]);
  const byTour = new Map<string, OpenHutTour>();
  for (const r of rows) {
    let t = byTour.get(r.id);
    if (!t) byTour.set(r.id, (t = { mode: "confirm", id: r.id, title: r.title, date: r.date, huts: [] }));
    if (t.huts.some((h) => h.ref === r.hutRef)) continue;
    t.huts.push({ ref: r.hutRef, name: names.get(r.hutRef) ?? r.hutRef, ele: getCatalogHut(r.hutRef)?.ele ?? null, kind: r.kind });
  }
  for (const r of trackRows) {
    const name = names.get(r.hutRef);
    if (!name) continue; // Eintrag existiert nicht mehr (z. B. geloeschte eigene Huette)
    let t = byTour.get(r.id);
    if (!t) byTour.set(r.id, (t = { mode: "track", id: r.id, title: r.title, date: r.date, huts: [] }));
    t.huts.push({ ref: r.hutRef, name, ele: getCatalogHut(r.hutRef)?.ele ?? null, kind: "stop" });
  }
  return [...byTour.values()].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
}

/** Anzahl eigener Huettenbesuche, die an der Tour haengen (fuer die Loeschen-Rueckfrage). */
export async function countOwnTourHutVisits(userId: string, tourId: string): Promise<number> {
  if (!UUID_RE.test(tourId)) return 0;
  const [r] = await db
    .select({ n: count() })
    .from(hutVisits)
    .where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)));
  return r?.n ?? 0;
}
