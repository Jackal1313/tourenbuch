/**
 * Touren-Repository. Jede Lesefunktion nimmt die `userId` des Anfragenden und wendet
 * die Sichtbarkeitsregeln aus `lib/authz.ts` in SQL an. Schreibfunktionen pruefen
 * `canEditTour`. Seiten/Actions fragen nicht direkt `db` ab, sondern gehen hierueber.
 */
import "server-only";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { canEditTour, tourOwnedBy, tourReadableBy, type TourAccessInfo } from "../../authz";
import type { CompanionInput } from "../../companions";
import { isIsoDate } from "../../dates";
import { gradesFrom, type TourFilters } from "../../tour-filters";
import type { DifficultyScale, LngLat, PeakRouteRole } from "../../types";
import { db } from "../index";
import {
  hutVisits,
  listUserShares,
  tourCompanions,
  tourDifficulties,
  tourListItems,
  tourLists,
  tourPeaks,
  tours,
  tourUserShares,
  tourWeather,
  users,
} from "../schema";
import { listCompanionsForTours, replaceTourCompanionsTx } from "./companions";
import { resolveRoute, type RouteInput } from "./routes";
import { replaceTourUserSharesTx } from "./shares";
import { publicUserNameSql } from "./users";
import { refreshTrackHuts, syncTourHuts, type TourHutWrite } from "./tour-huts";

export type { TourFilters };
export type TourRow = typeof tours.$inferSelect;
export type NewTour = typeof tours.$inferInsert;
export type TourPeakRow = typeof tourPeaks.$inferSelect;

/** Spalten fuer Listen (ohne Track/Profil, um Payload klein zu halten). */
const listColumns = {
  id: tours.id,
  ownerId: tours.ownerId,
  status: tours.status,
  aborted: tours.aborted,
  title: tours.title,
  date: tours.date,
  endDate: tours.endDate,
  type: tours.type,
  distanceM: tours.distanceM,
  ascentM: tours.ascentM,
  descentM: tours.descentM,
  durationS: tours.durationS,
  maxAltM: tours.maxAltM,
  source: tours.source,
  rating: tours.rating,
  visibility: tours.visibility,
  createdAt: tours.createdAt,
};

export interface TourListExtras {
  ownerName: string | null;
  peaks: { name: string; ele: number | null }[];
  difficulties: { scale: DifficultyScale; grade: string }[];
  weather: { symbol: string | null; weatherCode: number | null; tempMax: number | null } | null;
}

export type TourListItem = { [K in keyof typeof listColumns]: TourRow[K] } & { isOwner: boolean } & TourListExtras;

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function buildTourFilterConditions(userId: string, filters: TourFilters = {}): SQL[] {
  const conds: SQL[] = [tourReadableBy(userId)];
  if (filters.tab === "ideas") conds.push(tourOwnedBy(userId), eq(tours.status, "idea"));
  if (filters.tab === "done") conds.push(tourOwnedBy(userId), eq(tours.status, "done"));
  if (filters.tab === "shared") conds.push(sql`${tours.ownerId} <> ${userId}`);
  if (filters.aborted !== undefined) conds.push(eq(tours.aborted, filters.aborted));
  if (filters.person) conds.push(eq(tours.ownerId, filters.person));
  if (filters.companion) {
    const parts = [filters.companion].flat().map((c) => {
      const val = c.slice(2);
      return c.startsWith("u:")
        ? sql`${tourCompanions.userId} = ${val}`
        : sql`lower(trim(${tourCompanions.name})) = ${val.trim().toLocaleLowerCase("de")}`;
    });
    conds.push(sql`exists (select 1 from ${tourCompanions} where ${tourCompanions.tourId} = ${tours.id} and (${sql.join(parts, sql` or `)}))`);
  }
  if (filters.status) {
    const s = Array.isArray(filters.status) ? filters.status : [filters.status];
    if (s.length) conds.push(inArray(tours.status, s));
  }
  if (filters.type) {
    const t = Array.isArray(filters.type) ? filters.type : [filters.type];
    if (t.length) conds.push(inArray(tours.type, t));
  }
  if (filters.year) {
    const ys = [filters.year].flat();
    if (ys.length) conds.push(sql`extract(year from ${tours.date}) in (${sql.join(ys.map((y) => sql`${y}`), sql`, `)})`);
  }
  if (filters.search?.trim()) {
    const q = `%${escapeLike(filters.search.trim())}%`;
    conds.push(
      or(
        ilike(tours.title, q),
        ilike(tours.notes, q),
        sql`exists (select 1 from ${tourPeaks} where ${tourPeaks.tourId} = ${tours.id} and (${tourPeaks.name} ilike ${q} or ${tourPeaks.routeText} ilike ${q}))`,
      )!,
    );
  }
  if (filters.difficultyScale) {
    const gradeCond = filters.gradeFrom
      ? sql` and ${tourDifficulties.grade} in (${sql.join(
          gradesFrom(filters.difficultyScale, filters.gradeFrom).map((g) => sql`${g}`),
          sql`, `,
        )})`
      : sql``;
    conds.push(
      sql`exists (select 1 from ${tourDifficulties} where ${tourDifficulties.tourId} = ${tours.id} and ${tourDifficulties.scale} = ${filters.difficultyScale}${gradeCond})`,
    );
  }
  return conds;
}

function orderBy(filters: TourFilters): SQL[] {
  return filters.sort === "date_asc"
    ? [sql`${tours.date} asc nulls last`, asc(tours.createdAt)]
    : [sql`${tours.date} desc nulls last`, desc(tours.createdAt)];
}

/** Alle fuer `userId` sichtbaren Touren mit Gipfeln, Schwierigkeiten und Wettersymbol. */
export async function listVisibleTours(userId: string, filters: TourFilters = {}): Promise<TourListItem[]> {
  const rows = await db
    .select({ ...listColumns, ownerName: publicUserNameSql })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(...buildTourFilterConditions(userId, filters)))
    .orderBy(...orderBy(filters))
    .limit(Math.min(filters.limit ?? 500, 2000))
    .offset(filters.offset ?? 0);
  return enrichListRows(userId, rows);
}

/**
 * Touren in vorgegebener Reihenfolge (z. B. Listen), nur fuer `userId` lesbare; unbekannte IDs
 * fallen weg.
 */
export async function listToursByIds(userId: string, ids: readonly string[]): Promise<TourListItem[]> {
  const wanted = ids.filter(isUuid);
  if (!wanted.length) return [];
  const rows = await db
    .select({ ...listColumns, ownerName: publicUserNameSql })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(inArray(tours.id, wanted), tourReadableBy(userId)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return enrichListRows(
    userId,
    wanted.flatMap((id) => {
      const r = byId.get(id);
      return r ? [r] : [];
    }),
  );
}

type ListRow = { [K in keyof typeof listColumns]: TourRow[K] } & { ownerName: string | null };

async function enrichListRows(userId: string, rows: ListRow[]): Promise<TourListItem[]> {
  if (!rows.length) return [];
  const ids = rows.map((r) => r.id);

  const [peakRows, diffRows, weatherRows] = await Promise.all([
    db
      .select({ tourId: tourPeaks.tourId, name: tourPeaks.name, ele: tourPeaks.ele, sortOrder: tourPeaks.sortOrder })
      .from(tourPeaks)
      .where(inArray(tourPeaks.tourId, ids))
      .orderBy(asc(tourPeaks.sortOrder)),
    db
      .select({ tourId: tourDifficulties.tourId, scale: tourDifficulties.scale, grade: tourDifficulties.grade })
      .from(tourDifficulties)
      .where(inArray(tourDifficulties.tourId, ids))
      .orderBy(asc(tourDifficulties.sortOrder)),
    db
      .select({
        tourId: tourWeather.tourId,
        symbol: tourWeather.symbol,
        weatherCode: tourWeather.weatherCode,
        tempMax: tourWeather.tempMax,
      })
      .from(tourWeather)
      .where(inArray(tourWeather.tourId, ids)),
  ]);

  const peaksBy = new Map<string, TourListExtras["peaks"]>();
  for (const p of peakRows) {
    const list = peaksBy.get(p.tourId) ?? [];
    if (!list.some((x) => x.name === p.name)) list.push({ name: p.name, ele: p.ele });
    peaksBy.set(p.tourId, list);
  }
  const diffBy = new Map<string, TourListExtras["difficulties"]>();
  for (const d of diffRows) {
    const list = diffBy.get(d.tourId) ?? [];
    list.push({ scale: d.scale, grade: d.grade });
    diffBy.set(d.tourId, list);
  }
  const weatherBy = new Map(weatherRows.map((w) => [w.tourId, { symbol: w.symbol, weatherCode: w.weatherCode, tempMax: w.tempMax }]));

  return rows.map((r) => ({
    ...r,
    isOwner: r.ownerId === userId,
    peaks: peaksBy.get(r.id) ?? [],
    difficulties: diffBy.get(r.id) ?? [],
    weather: weatherBy.get(r.id) ?? null,
  }));
}

/** Auswahlwerte fuer die Filterleiste: vorhandene Jahre und Besitzer der sichtbaren Touren. */
/** Anzahl je Reiter der Tourenseite (eigene Ideen, eigene gemachte, mit mir geteilt). */
export async function getTourTabCounts(userId: string): Promise<Record<"ideas" | "done" | "shared", number>> {
  const count = async (tab: "ideas" | "done" | "shared") => {
    const [r] = await db
      .select({ n: sql<number>`count(*)::int` })
      .from(tours)
      .where(and(...buildTourFilterConditions(userId, { tab })));
    return r?.n ?? 0;
  };
  const [ideas, done, shared] = await Promise.all([count("ideas"), count("done"), count("shared")]);
  return { ideas, done, shared };
}

export async function getFilterOptions(userId: string): Promise<{ years: number[]; people: { id: string; name: string }[]; companions: { value: string; label: string }[] }> {
  const [yearRows, peopleRows, companionRows] = await Promise.all([
    db
      .selectDistinct({ year: sql<number>`extract(year from ${tours.date})::int` })
      .from(tours)
      .where(and(tourReadableBy(userId), sql`${tours.date} is not null`)),
    db
      .selectDistinct({ id: users.id, name: publicUserNameSql })
      .from(tours)
      .innerJoin(users, eq(users.id, tours.ownerId))
      .where(tourReadableBy(userId)),
    db
      .selectDistinct({ userId: tourCompanions.userId, name: sql<string>`coalesce(${tourCompanions.name}, ${publicUserNameSql})` })
      .from(tourCompanions)
      .innerJoin(tours, eq(tours.id, tourCompanions.tourId))
      .leftJoin(users, eq(users.id, tourCompanions.userId))
      .where(tourReadableBy(userId)),
  ]);
  const seen = new Set<string>();
  const companions: { value: string; label: string }[] = [];
  for (const r of companionRows) {
    const value = r.userId ? `u:${r.userId}` : `n:${r.name}`;
    const key = r.userId ? value : `n:${r.name.trim().toLocaleLowerCase("de")}`;
    if (seen.has(key)) continue;
    seen.add(key);
    companions.push({ value, label: r.name });
  }
  companions.sort((a, b) => a.label.localeCompare(b.label, "de"));
  return {
    companions,
    years: yearRows.map((r) => r.year).filter((y) => y != null).sort((a, b) => b - a),
    people: peopleRows.sort((a, b) => a.name.localeCompare(b.name, "de")),
  };
}

export interface TourForUser {
  tour: TourRow;
  canEdit: boolean;
  isOwner: boolean;
}

/** Eine Tour, falls `userId` sie sehen darf, sonst null (=> 404, nicht 403, um Existenz nicht zu verraten). */
export async function getTourForUser(userId: string, tourId: string): Promise<TourForUser | null> {
  if (!isUuid(tourId)) return null;
  const [tour] = await db
    .select()
    .from(tours)
    .where(and(eq(tours.id, tourId), tourReadableBy(userId)))
    .limit(1);
  if (!tour) return null;
  return { tour, canEdit: canEditTour(userId, tour), isOwner: tour.ownerId === userId };
}

/** Tour zum Bearbeiten laden; null wenn nicht vorhanden oder nicht Besitzer. */
export async function getTourForEdit(userId: string, tourId: string): Promise<TourRow | null> {
  const res = await getTourForUser(userId, tourId);
  return res?.canEdit ? res.tour : null;
}

export interface TourDetail extends TourForUser {
  ownerName: string;
  peaks: TourPeakRow[];
  difficulties: { scale: DifficultyScale; grade: string }[];
}

/** Tour mit Gipfeln/Routen und Schwierigkeiten (Detailseite, Bearbeiten-Formular). */
export async function getTourDetail(userId: string, tourId: string): Promise<TourDetail | null> {
  const base = await getTourForUser(userId, tourId);
  if (!base) return null;
  const [peaks, difficulties, [owner]] = await Promise.all([
    db.select().from(tourPeaks).where(eq(tourPeaks.tourId, tourId)).orderBy(asc(tourPeaks.sortOrder), asc(tourPeaks.role)),
    db
      .select({ scale: tourDifficulties.scale, grade: tourDifficulties.grade })
      .from(tourDifficulties)
      .where(eq(tourDifficulties.tourId, tourId))
      .orderBy(asc(tourDifficulties.sortOrder)),
    db
      .select({ name: publicUserNameSql })
      .from(users)
      .where(eq(users.id, base.tour.ownerId))
      .limit(1),
  ]);
  return { ...base, ownerName: owner?.name ?? "", peaks, difficulties };
}

/** Zugriffsinfo fuer die puren authz-Funktionen (z. B. in Tests oder komplexen Actions). */
export async function getTourAccessInfo(tourId: string): Promise<TourAccessInfo | null> {
  if (!isUuid(tourId)) return null;
  const [tour] = await db
    .select({ ownerId: tours.ownerId, visibility: tours.visibility })
    .from(tours)
    .where(eq(tours.id, tourId))
    .limit(1);
  if (!tour) return null;
  const [shares, companions, lists] = await Promise.all([
    db.select({ userId: tourUserShares.userId }).from(tourUserShares).where(eq(tourUserShares.tourId, tourId)),
    db
      .select({ userId: tourCompanions.userId })
      .from(tourCompanions)
      .where(and(eq(tourCompanions.tourId, tourId), sql`${tourCompanions.userId} is not null`)),
    db
      .select({ id: tourLists.id, ownerId: tourLists.ownerId, visibility: tourLists.visibility })
      .from(tourListItems)
      .innerJoin(tourLists, eq(tourLists.id, tourListItems.listId))
      .where(eq(tourListItems.tourId, tourId)),
  ]);
  const listShares = lists.length
    ? await db
        .select({ listId: listUserShares.listId, userId: listUserShares.userId })
        .from(listUserShares)
        .where(inArray(listUserShares.listId, lists.map((l) => l.id)))
    : [];
  return {
    ...tour,
    sharedUserIds: shares.map((s) => s.userId),
    companionUserIds: companions.map((c) => c.userId!),
    lists: lists.map((l) => ({
      ownerId: l.ownerId,
      visibility: l.visibility,
      sharedUserIds: listShares.filter((x) => x.listId === l.id).map((x) => x.userId),
    })),
  };
}

/** Neue Tour fuer `ownerId` anlegen (ohne Gipfel/Schwierigkeiten, siehe `saveTourWithRelations`). */
export async function createTour(ownerId: string, data: Omit<NewTour, "ownerId" | "createdAt" | "updatedAt">) {
  const [row] = await db
    .insert(tours)
    .values({ ...data, ownerId })
    .returning();
  if (row) await refreshTrackHutsSafe(ownerId, row.id, data.track);
  return row;
}

/** Track-Huetten nach dem Speichern aktualisieren; ein Fehler bricht das Speichern nicht ab (Nachlauf holt es nach). */
async function refreshTrackHutsSafe(userId: string, tourId: string, track: readonly LngLat[] | null | undefined) {
  try {
    await refreshTrackHuts(userId, tourId, track);
  } catch (err) {
    console.error("refreshTrackHuts fehlgeschlagen", tourId, err);
  }
}

/** Tour aktualisieren; nur Besitzer. Liefert null, wenn nicht erlaubt/nicht gefunden. */
export async function updateTour(
  userId: string,
  tourId: string,
  data: Partial<Omit<NewTour, "id" | "ownerId" | "createdAt" | "updatedAt">>,
) {
  if (!isUuid(tourId)) return null;
  const [row] = await db
    .update(tours)
    .set(data)
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .returning();
  if (row && data.track !== undefined) await refreshTrackHutsSafe(userId, row.id, data.track);
  return row ?? null;
}

/**
 * Tour loeschen; nur Besitzer. Eigene Huettenbesuche der Tour bleiben standardmaessig im Huettenbuch
 * (nur von der Tour geloest); mit `deleteHutVisits` werden sie in derselben Transaktion mitgeloescht.
 */
export async function deleteTour(userId: string, tourId: string, opts: { deleteHutVisits?: boolean } = {}): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  return db.transaction(async (tx) => {
    const [own] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
      .for("update")
      .limit(1);
    if (!own) return false;
    if (opts.deleteHutVisits) await tx.delete(hutVisits).where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)));
    await tx.delete(tours).where(eq(tours.id, tourId));
    return true;
  });
}

// ---------------------------------------------------------------------------
// Speichern mit Gipfeln, Routen und Schwierigkeiten
// ---------------------------------------------------------------------------

export interface PeakWrite {
  osmId?: number | null;
  name: string;
  ele?: number | null;
  up?: RouteInput | null;
  down?: RouteInput | null;
}

export interface TourWrite {
  /** Spalten der Tour (ohne `id`/`ownerId`). */
  fields: Partial<Omit<NewTour, "id" | "ownerId" | "createdAt" | "updatedAt">> & Pick<NewTour, "title">;
  difficulties: { scale: DifficultyScale; grade: string }[];
  peaks: PeakWrite[];
  /**
   * App-Nutzer, an die die Tour freigegeben ist (`tour_user_shares`). `undefined` = unveraendert
   * lassen. Unbekannte Nutzer und der Besitzer selbst werden ignoriert.
   */
  userShares?: string[];
  /** Begleitung (App-Nutzer oder Freitext). `undefined` = unveraendert lassen. */
  companions?: CompanionInput[];
  /**
   * Huetten der Tour samt bestaetigten Besuchen (`lib/db/repos/tour-huts.ts`). `undefined` = Huetten
   * und Besuche unveraendert lassen.
   */
  huts?: TourHutWrite[];
}

/** Zeilen fuer `tour_peaks`: Gipfel mit gleicher `sortOrder` gehoeren zusammen (Aufstieg/Abstieg). */
export interface PeakRowPlan {
  peak: PeakWrite;
  sortOrder: number;
  role: PeakRouteRole | null;
  route: RouteInput | null;
}

export function expandPeakRows(peaks: PeakWrite[]): PeakRowPlan[] {
  return peaks.flatMap((peak, i): PeakRowPlan[] => {
    if (peak.up && peak.down) {
      return [
        { peak, sortOrder: i, role: "up", route: peak.up },
        { peak, sortOrder: i, role: "down", route: peak.down },
      ];
    }
    if (peak.up) return [{ peak, sortOrder: i, role: null, route: peak.up }];
    if (peak.down) return [{ peak, sortOrder: i, role: "down", route: peak.down }];
    return [{ peak, sortOrder: i, role: null, route: null }];
  });
}

/**
 * Legt eine Tour an (`tourId` null/undefined) oder aktualisiert sie (nur Besitzer) –
 * inklusive Ersetzen von Schwierigkeiten und Gipfeln/Routen in einer Transaktion.
 * Liefert die gespeicherte Tour oder null (nicht gefunden/nicht erlaubt).
 */
export async function saveTourWithRelations(
  userId: string,
  tourId: string | null,
  data: TourWrite,
  newId?: string,
): Promise<TourRow | null> {
  if (tourId && !isUuid(tourId)) return null;
  // Ideen sind nie abgebrochen
  const fields = data.fields.status === "idea" ? { ...data.fields, aborted: false } : data.fields;
  const saved = await db.transaction(async (tx) => {
    let row: TourRow | undefined;
    if (tourId) {
      [row] = await tx
        .update(tours)
        .set(fields)
        .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
        .returning();
      if (!row) return null;
      await tx.delete(tourDifficulties).where(eq(tourDifficulties.tourId, tourId));
      await tx.delete(tourPeaks).where(eq(tourPeaks.tourId, tourId));
    } else {
      [row] = await tx
        .insert(tours)
        .values({ ...fields, ...(newId ? { id: newId } : {}), ownerId: userId })
        .returning();
    }
    if (!row) return null;

    if (data.difficulties.length) {
      await tx
        .insert(tourDifficulties)
        .values(data.difficulties.map((d, i) => ({ tourId: row.id, scale: d.scale, grade: d.grade, sortOrder: i })));
    }
    const rows = [];
    for (const r of expandPeakRows(data.peaks)) {
      const routeId = r.route ? await resolveRoute(tx, userId, r.peak, r.route) : null;
      rows.push({
        tourId: row.id,
        osmId: r.peak.osmId ?? null,
        name: r.peak.name,
        ele: r.peak.ele ?? null,
        routeId,
        routeText: r.route?.name ?? null,
        role: r.role,
        sortOrder: r.sortOrder,
      });
    }
    if (rows.length) await tx.insert(tourPeaks).values(rows);

    if (data.huts !== undefined) {
      await syncTourHuts(tx, userId, row.id, { type: row.type, date: row.date }, data.huts);
    }

    if (data.userShares !== undefined) await replaceTourUserSharesTx(tx, userId, row.id, data.userShares);
    if (data.companions !== undefined) await replaceTourCompanionsTx(tx, userId, row.id, data.companions);
    return row;
  });
  if (saved && fields.track !== undefined) await refreshTrackHutsSafe(userId, saved.id, fields.track);
  return saved;
}

export interface MarkDoneInput {
  /** Tourdatum (ISO `YYYY-MM-DD`), Pflicht. */
  date: string;
  /** Abgebrochen (z. B. Umkehr vor dem Gipfel). */
  aborted?: boolean;
  /** Begleitung; `undefined` = vorhandene Begleitung behalten. */
  companions?: CompanionInput[];
}

/**
 * Idee als gemacht eintragen (nur Besitzer, nur Status `idea`): Status `done`, Datum, Flag `aborted`,
 * optional Begleitung. Ein Enddatum bleibt nur, wenn es nach dem neuen Datum liegt.
 * Liefert die aktualisierte Tour oder null (nicht gefunden, nicht Besitzer, keine Idee, Datum ungueltig).
 */
export async function markTourDone(userId: string, tourId: string, input: MarkDoneInput): Promise<TourRow | null> {
  if (!isUuid(tourId) || !isIsoDate(input.date)) return null;
  return db.transaction(async (tx) => {
    const [cur] = await tx
      .select({ id: tours.id, endDate: tours.endDate })
      .from(tours)
      .where(and(eq(tours.id, tourId), tourOwnedBy(userId), eq(tours.status, "idea")))
      .for("update")
      .limit(1);
    if (!cur) return null;
    const [row] = await tx
      .update(tours)
      .set({
        status: "done",
        date: input.date,
        endDate: cur.endDate && cur.endDate > input.date ? cur.endDate : null,
        aborted: Boolean(input.aborted),
      })
      .where(eq(tours.id, tourId))
      .returning();
    if (row && input.companions !== undefined) await replaceTourCompanionsTx(tx, userId, tourId, input.companions);
    return row ?? null;
  });
}

// ---------------------------------------------------------------------------
// Karte
// ---------------------------------------------------------------------------

export interface MapTour {
  id: string;
  title: string;
  status: TourRow["status"];
  aborted: boolean;
  date: string | null;
  type: TourRow["type"];
  ownerName: string;
  isOwner: boolean;
  /** Auf hoechstens `MAP_TRACK_MAX_POINTS` Punkte ausgeduennt; leer, wenn kein Track. */
  track: LngLat[];
  start: LngLat | null;
}

export const MAP_TRACK_MAX_POINTS = 150;

/** Gleichmaessig ausduennen, Start und Ende bleiben erhalten. */
export function thinTrack(track: readonly LngLat[], max = MAP_TRACK_MAX_POINTS): LngLat[] {
  if (track.length <= max) return [...track];
  const out: LngLat[] = [];
  const step = (track.length - 1) / (max - 1);
  for (let i = 0; i < max; i++) out.push(track[Math.round(i * step)]!);
  return out;
}

/** Alle fuer `userId` sichtbaren Touren mit (ausgeduenntem) Track bzw. Startpunkt fuer die Uebersichtskarte. */
export async function listToursForMap(userId: string, filters: TourFilters = {}): Promise<MapTour[]> {
  const rows = await db
    .select({
      id: tours.id,
      title: tours.title,
      status: tours.status,
      aborted: tours.aborted,
      date: tours.date,
      type: tours.type,
      ownerId: tours.ownerId,
      track: tours.track,
      startPoint: tours.startPoint,
      ownerName: publicUserNameSql,
    })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(...buildTourFilterConditions(userId, filters)))
    .orderBy(...orderBy(filters))
    .limit(1000);
  return rows.map((r) => {
    const track = r.track && r.track.length >= 2 ? thinTrack(r.track) : [];
    return {
      id: r.id,
      title: r.title,
      status: r.status,
      aborted: r.aborted,
      date: r.date,
      type: r.type,
      ownerName: r.ownerName,
      isOwner: r.ownerId === userId,
      track,
      start: r.startPoint ?? track[0] ?? null,
    };
  });
}

/**
 * Touren in vorgegebener Reihenfolge mit (ausgeduenntem) Track fuer die Karte einer Liste; nur Touren,
 * die `userId` lesen darf (unlesbare fallen weg).
 */
export async function listToursForMapByIds(userId: string, ids: readonly string[]): Promise<MapTour[]> {
  const wanted = ids.filter(isUuid);
  if (!wanted.length) return [];
  const rows = await db
    .select({
      id: tours.id,
      title: tours.title,
      status: tours.status,
      aborted: tours.aborted,
      date: tours.date,
      type: tours.type,
      ownerId: tours.ownerId,
      track: tours.track,
      startPoint: tours.startPoint,
      ownerName: publicUserNameSql,
    })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(inArray(tours.id, wanted), tourReadableBy(userId)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return wanted.flatMap((id) => {
    const r = byId.get(id);
    if (!r) return [];
    const track = r.track && r.track.length >= 2 ? thinTrack(r.track) : [];
    return [
      {
        id: r.id,
        title: r.title,
        status: r.status,
        aborted: r.aborted,
        date: r.date,
        type: r.type,
        ownerName: r.ownerName,
        isOwner: r.ownerId === userId,
        track,
        start: r.startPoint ?? track[0] ?? null,
      },
    ];
  });
}

/** Eigene Touren (Ideen und gemachte) nach Titel durchsuchen, z. B. zum Hinzufuegen zu einer Liste. */
export async function searchOwnTours(
  userId: string,
  query: string,
  limit = 20,
): Promise<{ id: string; title: string; date: string | null; status: TourRow["status"] }[]> {
  const q = query.trim().slice(0, 100);
  return db
    .select({ id: tours.id, title: tours.title, date: tours.date, status: tours.status })
    .from(tours)
    .where(and(tourOwnedBy(userId), q ? ilike(tours.title, `%${escapeLike(q)}%`) : undefined))
    .orderBy(sql`${tours.date} desc nulls last`, desc(tours.createdAt))
    .limit(Math.max(1, Math.min(limit, 50)));
}

// ---------------------------------------------------------------------------
// Export
// ---------------------------------------------------------------------------

export interface TourExportRow {
  tour: TourRow;
  ownerName: string;
  peaks: TourPeakRow[];
  difficulties: { scale: DifficultyScale; grade: string }[];
  weather: typeof tourWeather.$inferSelect | null;
  /** Begleitung (App-Nutzer ohne E-Mail, Freitext-Namen). */
  companions: string[];
}

/** Gefilterte, fuer `userId` sichtbare Touren mit allem fuer den CSV-Export (ohne Track/Profil). */
export async function listToursForExport(userId: string, filters: TourFilters = {}): Promise<TourExportRow[]> {
  const list = await db
    .select({ id: tours.id })
    .from(tours)
    .where(and(...buildTourFilterConditions(userId, filters)))
    .orderBy(...orderBy(filters))
    .limit(5000);
  if (!list.length) return [];
  const ids = list.map((r) => r.id);

  const all = getTableColumns(tours);
  const cols = Object.fromEntries(
    Object.entries(all).filter(([k]) => k !== "track" && k !== "profile" && k !== "startPoint"),
  ) as Omit<typeof all, "track" | "profile" | "startPoint">;
  const [tourRows, peakRows, diffRows, weatherRows, companionsBy] = await Promise.all([
    db
      .select({ ...cols, ownerName: publicUserNameSql })
      .from(tours)
      .innerJoin(users, eq(users.id, tours.ownerId))
      .where(inArray(tours.id, ids)),
    db.select().from(tourPeaks).where(inArray(tourPeaks.tourId, ids)).orderBy(asc(tourPeaks.sortOrder), asc(tourPeaks.role)),
    db
      .select()
      .from(tourDifficulties)
      .where(inArray(tourDifficulties.tourId, ids))
      .orderBy(asc(tourDifficulties.sortOrder)),
    db.select().from(tourWeather).where(inArray(tourWeather.tourId, ids)),
    listCompanionsForTours(userId, ids),
  ]);

  const group = <T extends { tourId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.tourId, [...(m.get(r.tourId) ?? []), r]);
    return m;
  };
  const peaksBy = group(peakRows);
  const diffBy = group(diffRows);
  const weatherBy = new Map(weatherRows.map((w) => [w.tourId, w]));
  const byId = new Map(tourRows.map((t) => [t.id, t]));

  return ids.flatMap((id) => {
    const t = byId.get(id);
    if (!t) return [];
    const { ownerName, ...rest } = t;
    return [
      {
        tour: { ...rest, track: null, profile: null, startPoint: null } as TourRow,
        ownerName,
        peaks: peaksBy.get(id) ?? [],
        difficulties: (diffBy.get(id) ?? []).map((d) => ({ scale: d.scale, grade: d.grade })),
        weather: weatherBy.get(id) ?? null,
        companions: companionsBy.get(id) ?? [],
      },
    ];
  });
}

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}

/** Eigene Tour mit gleicher Quell-URL (Duplikatwarnung beim URL-Import); neueste zuerst. */
export async function findOwnToursBySourceUrl(userId: string, urls: string[]): Promise<{ id: string; title: string; date: string | null }[]> {
  if (urls.length === 0) return [];
  return db
    .select({ id: tours.id, title: tours.title, date: tours.date })
    .from(tours)
    .where(and(eq(tours.ownerId, userId), inArray(tours.sourceUrl, urls)))
    .orderBy(desc(tours.createdAt))
    .limit(3);
}

/** Touren fuer den GPX-ZIP-Export: gefiltert, nur fuer `userId` sichtbare, mit Track bzw. Original-GPX. */
export const GPX_EXPORT_MAX_TOURS = 150;

export async function listToursForGpxExport(
  userId: string,
  filters: TourFilters = {},
): Promise<Pick<TourRow, "id" | "title" | "date" | "gpxKey" | "track">[]> {
  return db
    .select({ id: tours.id, title: tours.title, date: tours.date, gpxKey: tours.gpxKey, track: tours.track })
    .from(tours)
    .where(and(...buildTourFilterConditions(userId, filters), sql`(${tours.gpxKey} is not null or ${tours.track} is not null)`))
    .orderBy(...orderBy(filters))
    .limit(GPX_EXPORT_MAX_TOURS);
}
