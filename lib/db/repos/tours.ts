/**
 * Touren-Repository. Jede Lesefunktion nimmt die `userId` des Anfragenden und wendet
 * die Sichtbarkeitsregeln aus `lib/authz.ts` in SQL an. Schreibfunktionen pruefen
 * `canEditTour`. Seiten/Actions fragen nicht direkt `db` ab, sondern gehen hierueber.
 */
import "server-only";
import { and, asc, desc, eq, getTableColumns, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { canEditTour, shareableGroupIds, tourOwnedBy, tourReadableBy, type TourAccessInfo } from "../../authz";
import { planSnapshot } from "../../plan";
import { gradesFrom, type TourFilters } from "../../tour-filters";
import type { DifficultyScale, LngLat, PeakRouteRole } from "../../types";
import { db } from "../index";
import {
  groupMembers,
  groups,
  tourDifficulties,
  tourParticipants,
  tourPeaks,
  tours,
  tourShares,
  tourWeather,
  users,
} from "../schema";
import { resolveRoute, type RouteInput } from "./routes";
import { syncTourHuts, type TourHutWrite } from "./tour-huts";

export type { TourFilters };
export type TourRow = typeof tours.$inferSelect;
export type NewTour = typeof tours.$inferInsert;
export type TourPeakRow = typeof tourPeaks.$inferSelect;

/** Spalten fuer Listen (ohne Track/Profil, um Payload klein zu halten). */
const listColumns = {
  id: tours.id,
  ownerId: tours.ownerId,
  status: tours.status,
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
  if (filters.scope === "own") conds.push(tourOwnedBy(userId));
  if (filters.scope === "shared") conds.push(sql`${tours.ownerId} <> ${userId}`);
  if (filters.person) conds.push(eq(tours.ownerId, filters.person));
  if (filters.status) {
    const s = Array.isArray(filters.status) ? filters.status : [filters.status];
    if (s.length) conds.push(inArray(tours.status, s));
  }
  if (filters.type) {
    const t = Array.isArray(filters.type) ? filters.type : [filters.type];
    if (t.length) conds.push(inArray(tours.type, t));
  }
  if (filters.year) conds.push(sql`extract(year from ${tours.date}) = ${filters.year}`);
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
    .select({ ...listColumns, ownerName: sql<string | null>`coalesce(${users.displayName}, ${users.name}, ${users.email})` })
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(...buildTourFilterConditions(userId, filters)))
    .orderBy(...orderBy(filters))
    .limit(Math.min(filters.limit ?? 500, 2000))
    .offset(filters.offset ?? 0);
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
export async function getFilterOptions(userId: string): Promise<{ years: number[]; people: { id: string; name: string }[] }> {
  const [yearRows, peopleRows] = await Promise.all([
    db
      .selectDistinct({ year: sql<number>`extract(year from ${tours.date})::int` })
      .from(tours)
      .where(and(tourReadableBy(userId), sql`${tours.date} is not null`)),
    db
      .selectDistinct({ id: users.id, name: sql<string>`coalesce(${users.displayName}, ${users.name}, ${users.email})` })
      .from(tours)
      .innerJoin(users, eq(users.id, tours.ownerId))
      .where(tourReadableBy(userId)),
  ]);
  return {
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
      .select({ name: sql<string>`coalesce(${users.displayName}, ${users.name}, ${users.email})` })
      .from(users)
      .where(eq(users.id, base.tour.ownerId))
      .limit(1),
  ]);
  return { ...base, ownerName: owner?.name ?? "", peaks, difficulties };
}

/** Zugriffsinfo fuer die puren authz-Funktionen (z. B. in Tests oder komplexen Actions). */
export async function getTourAccessInfo(tourId: string): Promise<TourAccessInfo | null> {
  const [tour] = await db
    .select({ ownerId: tours.ownerId, visibility: tours.visibility })
    .from(tours)
    .where(eq(tours.id, tourId))
    .limit(1);
  if (!tour) return null;
  const [participants, shares] = await Promise.all([
    db.select({ userId: tourParticipants.userId }).from(tourParticipants).where(eq(tourParticipants.tourId, tourId)),
    db.select({ groupId: tourShares.groupId }).from(tourShares).where(eq(tourShares.tourId, tourId)),
  ]);
  return {
    ...tour,
    participantIds: participants.map((p) => p.userId),
    sharedGroupIds: shares.map((s) => s.groupId),
  };
}

export async function getUserGroupIds(userId: string): Promise<string[]> {
  const rows = await db.select({ groupId: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
  return rows.map((r) => r.groupId);
}

/** Neue Tour fuer `ownerId` anlegen (ohne Gipfel/Schwierigkeiten, siehe `saveTourWithRelations`). */
export async function createTour(ownerId: string, data: Omit<NewTour, "ownerId" | "createdAt" | "updatedAt">) {
  const [row] = await db
    .insert(tours)
    .values({ ...data, ownerId })
    .returning();
  return row;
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
  return row ?? null;
}

/** Tour loeschen; nur Besitzer. */
export async function deleteTour(userId: string, tourId: string): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  const rows = await db
    .delete(tours)
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .returning({ id: tours.id });
  return rows.length > 0;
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
   * Gruppen, an die geteilt wird (wirksam bei visibility = 'groups'). `undefined` = Freigaben
   * unveraendert lassen. Gefiltert auf Gruppen, in denen der Besitzer Mitglied ist.
   */
  shareGroupIds?: string[];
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
  return db.transaction(async (tx) => {
    let row: TourRow | undefined;
    if (tourId) {
      [row] = await tx
        .update(tours)
        .set(data.fields)
        .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
        .returning();
      if (!row) return null;
      await tx.delete(tourDifficulties).where(eq(tourDifficulties.tourId, tourId));
      await tx.delete(tourPeaks).where(eq(tourPeaks.tourId, tourId));
    } else {
      [row] = await tx
        .insert(tours)
        .values({ ...data.fields, ...(newId ? { id: newId } : {}), ownerId: userId })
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

    if (data.shareGroupIds !== undefined) {
      const memberOf = await tx.select({ groupId: groupMembers.groupId }).from(groupMembers).where(eq(groupMembers.userId, userId));
      const allowed = shareableGroupIds(
        data.shareGroupIds,
        memberOf.map((m) => m.groupId),
      );
      await tx.delete(tourShares).where(eq(tourShares.tourId, row.id));
      if (allowed.length) await tx.insert(tourShares).values(allowed.map((groupId) => ({ tourId: row.id, groupId, sharedBy: userId })));
    }
    return row;
  });
}

/**
 * Gruppen, an die eine Tour geteilt ist. Der Besitzer sieht alle, andere Nutzer nur Gruppen,
 * in denen sie selbst Mitglied sind (Gruppennamen fremder Gruppen bleiben verborgen).
 */
export async function getTourShareGroups(userId: string, tourId: string): Promise<{ id: string; name: string }[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({ id: groups.id, name: groups.name, ownerId: tours.ownerId, memberId: groupMembers.userId })
    .from(tourShares)
    .innerJoin(tours, eq(tours.id, tourShares.tourId))
    .innerJoin(groups, eq(groups.id, tourShares.groupId))
    .leftJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, userId)))
    .where(and(eq(tourShares.tourId, tourId), tourReadableBy(userId)))
    .orderBy(asc(groups.name));
  return rows.filter((r) => r.ownerId === userId || r.memberId != null).map((r) => ({ id: r.id, name: r.name }));
}

/** Gruppen-IDs, an die die eigene Tour geteilt ist (fuer das Formular; nur Besitzer). */
export async function getOwnTourShareGroupIds(userId: string, tourId: string): Promise<string[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({ groupId: tourShares.groupId })
    .from(tourShares)
    .innerJoin(tours, eq(tours.id, tourShares.tourId))
    .where(and(eq(tourShares.tourId, tourId), tourOwnedBy(userId)));
  return rows.map((r) => r.groupId);
}

export interface ActualValues {
  date?: string | null;
  endDate?: string | null;
  distanceM?: number | null;
  ascentM?: number | null;
  descentM?: number | null;
  durationS?: number | null;
  maxAltM?: number | null;
}

/**
 * Geplante Tour als gemacht markieren (nur Besitzer, nur Status `planned`): Plan-Werte werden
 * in `tours.plan` eingefroren, `actual` ueberschreibt die Kennzahlen (nicht angegebene bleiben).
 * Liefert die aktualisierte Tour oder null.
 */
export async function markTourDone(userId: string, tourId: string, actual: ActualValues = {}): Promise<TourRow | null> {
  if (!isUuid(tourId)) return null;
  return db.transaction(async (tx) => {
    const [cur] = await tx
      .select()
      .from(tours)
      .where(and(eq(tours.id, tourId), tourOwnedBy(userId), eq(tours.status, "planned")))
      .for("update")
      .limit(1);
    if (!cur) return null;
    const set: Partial<NewTour> = { status: "done", plan: cur.plan ?? planSnapshot(cur) };
    for (const k of ["date", "endDate", "distanceM", "ascentM", "descentM", "durationS", "maxAltM"] as const) {
      if (actual[k] !== undefined) (set as Record<string, unknown>)[k] = actual[k];
    }
    const [row] = await tx.update(tours).set(set).where(eq(tours.id, tourId)).returning();
    return row ?? null;
  });
}

// ---------------------------------------------------------------------------
// Karte und Kalender
// ---------------------------------------------------------------------------

export interface MapTour {
  id: string;
  title: string;
  status: TourRow["status"];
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
      date: tours.date,
      type: tours.type,
      ownerId: tours.ownerId,
      track: tours.track,
      startPoint: tours.startPoint,
      ownerName: sql<string>`coalesce(${users.displayName}, ${users.name}, split_part(${users.email}, '@', 1))`,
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
      date: r.date,
      type: r.type,
      ownerName: r.ownerName,
      isOwner: r.ownerId === userId,
      track,
      start: r.startPoint ?? track[0] ?? null,
    };
  });
}

export interface PlannedTourForIcs {
  id: string;
  title: string;
  date: string;
  endDate: string | null;
  startedAt: Date | null;
  durationS: number | null;
  type: TourRow["type"];
  distanceM: number | null;
  ascentM: number | null;
  notes: string | null;
  start: LngLat | null;
  peaks: string[];
  ownerName: string;
}

const icsColumns = {
  id: tours.id,
  title: tours.title,
  date: tours.date,
  endDate: tours.endDate,
  startedAt: tours.startedAt,
  durationS: tours.durationS,
  type: tours.type,
  distanceM: tours.distanceM,
  ascentM: tours.ascentM,
  notes: tours.notes,
  startPoint: tours.startPoint,
  ownerName: sql<string>`coalesce(${users.displayName}, ${users.name}, split_part(${users.email}, '@', 1))`,
};

async function attachIcsPeaks(rows: (Omit<PlannedTourForIcs, "date" | "start" | "peaks"> & { date: string | null; startPoint: LngLat | null })[]) {
  const dated = rows.filter((r): r is typeof r & { date: string } => r.date != null);
  if (!dated.length) return [];
  const peakRows = await db
    .select({ tourId: tourPeaks.tourId, name: tourPeaks.name, sortOrder: tourPeaks.sortOrder })
    .from(tourPeaks)
    .where(inArray(tourPeaks.tourId, dated.map((r) => r.id)))
    .orderBy(asc(tourPeaks.sortOrder));
  return dated.map(({ startPoint, ...r }): PlannedTourForIcs => ({
    ...r,
    start: startPoint,
    peaks: [...new Set(peakRows.filter((p) => p.tourId === r.id).map((p) => p.name))],
  }));
}

/** Eine sichtbare geplante Tour mit Datum fuer den .ics-Export; sonst null. */
export async function getPlannedTourForIcs(userId: string, tourId: string): Promise<PlannedTourForIcs | null> {
  if (!isUuid(tourId)) return null;
  const rows = await db
    .select(icsColumns)
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(eq(tours.id, tourId), eq(tours.status, "planned"), tourReadableBy(userId)))
    .limit(1);
  return (await attachIcsPeaks(rows))[0] ?? null;
}

/** Alle fuer `userId` sichtbaren geplanten Touren mit Datum (Gesamtfeed). */
export async function listPlannedToursForIcs(userId: string): Promise<PlannedTourForIcs[]> {
  const rows = await db
    .select(icsColumns)
    .from(tours)
    .innerJoin(users, eq(users.id, tours.ownerId))
    .where(and(eq(tours.status, "planned"), sql`${tours.date} is not null`, tourReadableBy(userId)))
    .orderBy(asc(tours.date))
    .limit(1000);
  return attachIcsPeaks(rows);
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
  participants: string[];
  groups: string[];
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
  const [tourRows, peakRows, diffRows, weatherRows, partRows, groupRows] = await Promise.all([
    db
      .select({ ...cols, ownerName: sql<string>`coalesce(${users.displayName}, ${users.name}, ${users.email})` })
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
    db
      .select({ tourId: tourParticipants.tourId, name: sql<string>`coalesce(${users.displayName}, ${users.name}, ${users.email})` })
      .from(tourParticipants)
      .innerJoin(users, eq(users.id, tourParticipants.userId))
      .where(inArray(tourParticipants.tourId, ids)),
    // Gruppennamen wie getTourShareGroups: Besitzer sieht alle, andere nur Gruppen, in denen sie Mitglied sind
    db
      .select({ tourId: tourShares.tourId, name: groups.name })
      .from(tourShares)
      .innerJoin(groups, eq(groups.id, tourShares.groupId))
      .innerJoin(tours, eq(tours.id, tourShares.tourId))
      .leftJoin(groupMembers, and(eq(groupMembers.groupId, groups.id), eq(groupMembers.userId, userId)))
      .where(and(inArray(tourShares.tourId, ids), sql`(${tours.ownerId} = ${userId} or ${groupMembers.userId} is not null)`))
      .orderBy(asc(groups.name)),
  ]);

  const group = <T extends { tourId: string }>(rows: T[]) => {
    const m = new Map<string, T[]>();
    for (const r of rows) m.set(r.tourId, [...(m.get(r.tourId) ?? []), r]);
    return m;
  };
  const peaksBy = group(peakRows);
  const diffBy = group(diffRows);
  const partBy = group(partRows);
  const groupBy = group(groupRows);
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
        participants: (partBy.get(id) ?? []).map((p) => p.name),
        groups: (groupBy.get(id) ?? []).map((g) => g.name),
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
