/**
 * Touren-Repository. Jede Lesefunktion nimmt die `userId` des Anfragenden und wendet
 * die Sichtbarkeitsregeln aus `lib/authz.ts` in SQL an. Schreibfunktionen pruefen
 * `canEditTour`. Feature-Agents erweitern dieses Modul (oder legen weitere Repos an),
 * statt in Seiten/Actions direkt `db` abzufragen.
 */
import "server-only";
import { and, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import { canEditTour, tourOwnedBy, tourReadableBy, type TourAccessInfo } from "../../authz";
import type { TourStatus, TourType } from "../../types";
import { db } from "../index";
import { groupMembers, tourParticipants, tours, tourShares } from "../schema";

export type TourRow = typeof tours.$inferSelect;
export type NewTour = typeof tours.$inferInsert;

export interface TourFilters {
  /** `own` = nur eigene, `shared` = nur fremde sichtbare, `all` (Standard) = beides. */
  scope?: "all" | "own" | "shared";
  status?: TourStatus | TourStatus[];
  type?: TourType | TourType[];
  /** Kalenderjahr des Tourdatums. */
  year?: number;
  /** Volltextsuche (einfach: Titel/Notizen, ILIKE). */
  search?: string;
  limit?: number;
  offset?: number;
}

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

export type TourListItem = { [K in keyof typeof listColumns]: TourRow[K] } & { isOwner: boolean };

export function buildTourFilterConditions(userId: string, filters: TourFilters = {}): SQL[] {
  const conds: SQL[] = [tourReadableBy(userId)];
  if (filters.scope === "own") conds.push(tourOwnedBy(userId));
  if (filters.scope === "shared") conds.push(sql`${tours.ownerId} <> ${userId}`);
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
    const q = `%${filters.search.trim().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    conds.push(or(ilike(tours.title, q), ilike(tours.notes, q))!);
  }
  return conds;
}

/** Alle fuer `userId` sichtbaren Touren, neueste zuerst. */
export async function listVisibleTours(userId: string, filters: TourFilters = {}): Promise<TourListItem[]> {
  const rows = await db
    .select(listColumns)
    .from(tours)
    .where(and(...buildTourFilterConditions(userId, filters)))
    .orderBy(sql`${tours.date} desc nulls last`, desc(tours.createdAt))
    .limit(Math.min(filters.limit ?? 500, 2000))
    .offset(filters.offset ?? 0);
  return rows.map((r) => ({ ...r, isOwner: r.ownerId === userId }));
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

/** Neue Tour fuer `ownerId` anlegen. */
export async function createTour(ownerId: string, data: Omit<NewTour, "id" | "ownerId" | "createdAt" | "updatedAt">) {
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

function isUuid(v: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
}
