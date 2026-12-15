/**
 * Tourenlisten (`tour_lists`, `tour_list_items`). Lesen: `listReadableBy` (Besitzer, alle Nutzer,
 * `list_user_shares`); wer eine Liste lesen darf, darf auch ihre Touren lesen. Aendern, Touren
 * hinzufuegen/entfernen/sortieren, loeschen: nur der Besitzer, und nur eigene Touren
 * (`canAddTourToList`). Freigaben: `lib/db/repos/shares.ts` (`setUserShares`, `setVisibility`),
 * Links: `lib/db/repos/share-links.ts`.
 */
import "server-only";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { canEditList, listOwnedBy, listReadableBy, tourOwnedBy } from "../../authz";
import type { TourVisibility } from "../../types";
import { db } from "../index";
import { tourListItems, tourLists, tours, users } from "../schema";
import { isUuid } from "./shares";
import { listToursByIds, type TourListItem } from "./tours";
import { publicUserNameSql } from "./users";

export type TourListRow = typeof tourLists.$inferSelect;

export const MAX_LIST_ITEMS = 500;
export const MAX_LIST_NAME = 120;
export const MAX_LIST_DESCRIPTION = 5000;

export interface ListSummary {
  id: string;
  ownerId: string;
  /** Anzeigename des Besitzers (ohne E-Mail). */
  ownerName: string;
  name: string;
  description: string | null;
  visibility: TourVisibility;
  tourCount: number;
  isOwner: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListDetail {
  list: ListSummary;
  canEdit: boolean;
  /** Touren in Listenreihenfolge. */
  tours: TourListItem[];
}

const summaryColumns = {
  id: tourLists.id,
  ownerId: tourLists.ownerId,
  ownerName: publicUserNameSql,
  name: tourLists.name,
  description: tourLists.description,
  visibility: tourLists.visibility,
  tourCount: sql<number>`(select count(*)::int from ${tourListItems} where ${tourListItems.listId} = ${tourLists.id})`,
  createdAt: tourLists.createdAt,
  updatedAt: tourLists.updatedAt,
};

/**
 * Fuer `userId` lesbare Listen, zuletzt geaenderte zuerst.
 * `scope`: `own` = nur eigene, `shared` = nur fremde lesbare, `all` (Standard) = beides.
 */
export async function listReadableLists(userId: string, scope: "all" | "own" | "shared" = "all"): Promise<ListSummary[]> {
  const rows = await db
    .select(summaryColumns)
    .from(tourLists)
    .innerJoin(users, eq(users.id, tourLists.ownerId))
    .where(
      and(
        listReadableBy(userId),
        scope === "own" ? listOwnedBy(userId) : scope === "shared" ? sql`${tourLists.ownerId} <> ${userId}` : undefined,
      ),
    )
    .orderBy(desc(tourLists.updatedAt), asc(tourLists.name))
    .limit(1000);
  return rows.map((r) => ({ ...r, isOwner: r.ownerId === userId }));
}

async function getSummary(userId: string, listId: string): Promise<ListSummary | null> {
  if (!isUuid(listId)) return null;
  const [row] = await db
    .select(summaryColumns)
    .from(tourLists)
    .innerJoin(users, eq(users.id, tourLists.ownerId))
    .where(and(eq(tourLists.id, listId), listReadableBy(userId)))
    .limit(1);
  return row ? { ...row, isOwner: row.ownerId === userId } : null;
}

/** IDs der Touren einer Liste in Listenreihenfolge (ohne Rechtepruefung, intern). */
async function itemTourIds(listId: string): Promise<string[]> {
  const rows = await db
    .select({ tourId: tourListItems.tourId })
    .from(tourListItems)
    .where(eq(tourListItems.listId, listId))
    .orderBy(asc(tourListItems.sortOrder), asc(tourListItems.addedAt));
  return rows.map((r) => r.tourId);
}

/** Liste mit Touren, falls `userId` sie lesen darf, sonst null (=> 404). */
export async function getListForUser(userId: string, listId: string): Promise<ListDetail | null> {
  const list = await getSummary(userId, listId);
  if (!list) return null;
  const tourItems = await listToursByIds(userId, await itemTourIds(listId));
  return { list, canEdit: canEditList(userId, list), tours: tourItems };
}

/** Tour-IDs einer lesbaren Liste (z. B. fuer die Karte der Liste); null, wenn nicht lesbar. */
export async function getListTourIds(userId: string, listId: string): Promise<string[] | null> {
  const list = await getSummary(userId, listId);
  return list ? itemTourIds(listId) : null;
}

export interface ListWrite {
  name: string;
  description?: string | null;
  visibility?: TourVisibility;
}

function cleanWrite(data: Partial<ListWrite>): Partial<ListWrite> | null {
  const out: Partial<ListWrite> = {};
  if (data.name !== undefined) {
    const name = data.name.replace(/\s+/g, " ").trim();
    if (!name || name.length > MAX_LIST_NAME) return null;
    out.name = name;
  }
  if (data.description !== undefined) {
    const d = data.description?.trim() ?? "";
    if (d.length > MAX_LIST_DESCRIPTION) return null;
    out.description = d || null;
  }
  if (data.visibility !== undefined) {
    if (data.visibility !== "private" && data.visibility !== "all_users") return null;
    out.visibility = data.visibility;
  }
  return out;
}

/** Neue Liste anlegen; null bei ungueltigem Namen/Beschreibung. */
export async function createList(ownerId: string, data: ListWrite): Promise<TourListRow | null> {
  const clean = cleanWrite(data);
  if (!clean?.name) return null;
  const [row] = await db
    .insert(tourLists)
    .values({ ownerId, name: clean.name, description: clean.description ?? null, visibility: clean.visibility ?? "private" })
    .returning();
  return row ?? null;
}

/** Name/Beschreibung/Sichtbarkeit einer eigenen Liste aendern; null = nicht erlaubt/ungueltig. */
export async function updateList(ownerId: string, listId: string, data: Partial<ListWrite>): Promise<TourListRow | null> {
  if (!isUuid(listId)) return null;
  const clean = cleanWrite(data);
  if (!clean) return null;
  const [row] = await db
    .update(tourLists)
    .set({ ...clean, updatedAt: new Date() })
    .where(and(eq(tourLists.id, listId), listOwnedBy(ownerId)))
    .returning();
  return row ?? null;
}

/** Eigene Liste loeschen (Touren bleiben erhalten). */
export async function deleteList(ownerId: string, listId: string): Promise<boolean> {
  if (!isUuid(listId)) return false;
  const rows = await db
    .delete(tourLists)
    .where(and(eq(tourLists.id, listId), listOwnedBy(ownerId)))
    .returning({ id: tourLists.id });
  return rows.length > 0;
}

export type ListItemResult = { ok: true } | { ok: false; error: "not_found" | "not_own_tour" | "too_many" };

async function lockOwnList(tx: Pick<typeof db, "select">, ownerId: string, listId: string) {
  const [l] = await tx
    .select({ id: tourLists.id })
    .from(tourLists)
    .where(and(eq(tourLists.id, listId), listOwnedBy(ownerId)))
    .for("no key update")
    .limit(1);
  return Boolean(l);
}

/** Eigene Tour ans Ende einer eigenen Liste setzen (bereits enthalten: ok, unveraendert). */
export async function addTourToList(ownerId: string, listId: string, tourId: string): Promise<ListItemResult> {
  if (!isUuid(listId) || !isUuid(tourId)) return { ok: false, error: "not_found" };
  return db.transaction(async (tx) => {
    if (!(await lockOwnList(tx, ownerId, listId))) return { ok: false, error: "not_found" } as const;
    const [t] = await tx.select({ id: tours.id }).from(tours).where(and(eq(tours.id, tourId), tourOwnedBy(ownerId))).limit(1);
    if (!t) return { ok: false, error: "not_own_tour" } as const;
    const [agg] = await tx
      .select({ n: sql<number>`count(*)::int`, max: sql<number | null>`max(${tourListItems.sortOrder})` })
      .from(tourListItems)
      .where(eq(tourListItems.listId, listId));
    if ((agg?.n ?? 0) >= MAX_LIST_ITEMS) return { ok: false, error: "too_many" } as const;
    await tx
      .insert(tourListItems)
      .values({ listId, tourId, sortOrder: (agg?.max ?? -1) + 1 })
      .onConflictDoNothing();
    await tx.update(tourLists).set({ updatedAt: new Date() }).where(eq(tourLists.id, listId));
    return { ok: true } as const;
  });
}

/** Tour aus einer eigenen Liste entfernen. */
export async function removeTourFromList(ownerId: string, listId: string, tourId: string): Promise<boolean> {
  if (!isUuid(listId) || !isUuid(tourId)) return false;
  return db.transaction(async (tx) => {
    if (!(await lockOwnList(tx, ownerId, listId))) return false;
    const rows = await tx
      .delete(tourListItems)
      .where(and(eq(tourListItems.listId, listId), eq(tourListItems.tourId, tourId)))
      .returning({ tourId: tourListItems.tourId });
    if (rows.length) await tx.update(tourLists).set({ updatedAt: new Date() }).where(eq(tourLists.id, listId));
    return rows.length > 0;
  });
}

/**
 * Reihenfolge einer eigenen Liste setzen: `tourIds` in gewuenschter Reihenfolge; nicht genannte
 * Touren der Liste folgen in bisheriger Reihenfolge, unbekannte IDs werden ignoriert.
 */
export async function reorderList(ownerId: string, listId: string, tourIds: readonly string[]): Promise<boolean> {
  if (!isUuid(listId)) return false;
  return db.transaction(async (tx) => {
    if (!(await lockOwnList(tx, ownerId, listId))) return false;
    const current = (
      await tx
        .select({ tourId: tourListItems.tourId })
        .from(tourListItems)
        .where(eq(tourListItems.listId, listId))
        .orderBy(asc(tourListItems.sortOrder), asc(tourListItems.addedAt))
    ).map((r) => r.tourId);
    const inList = new Set(current);
    const first = [...new Set(tourIds)].filter((id) => inList.has(id));
    const firstSet = new Set(first);
    const order = [...first, ...current.filter((id) => !firstSet.has(id))];
    for (const [i, tourId] of order.entries()) {
      await tx
        .update(tourListItems)
        .set({ sortOrder: i })
        .where(and(eq(tourListItems.listId, listId), eq(tourListItems.tourId, tourId)));
    }
    await tx.update(tourLists).set({ updatedAt: new Date() }).where(eq(tourLists.id, listId));
    return true;
  });
}

/** Fuer `viewerId` lesbare Listen, in denen die Tour steht (Chips an der Tour). */
export async function listListsForTour(viewerId: string, tourId: string): Promise<{ id: string; name: string; isOwner: boolean }[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({ id: tourLists.id, name: tourLists.name, ownerId: tourLists.ownerId })
    .from(tourListItems)
    .innerJoin(tourLists, eq(tourLists.id, tourListItems.listId))
    .where(and(eq(tourListItems.tourId, tourId), listReadableBy(viewerId)))
    .orderBy(asc(tourLists.name));
  return rows.map((r) => ({ id: r.id, name: r.name, isOwner: r.ownerId === viewerId }));
}

/** Eigene Listen mit Markierung, ob die Tour darin steht ("Zu Liste hinzufuegen" an der Tour). */
export async function listOwnListsForTour(ownerId: string, tourId: string): Promise<{ id: string; name: string; contains: boolean }[]> {
  const lists = await db
    .select({ id: tourLists.id, name: tourLists.name })
    .from(tourLists)
    .where(listOwnedBy(ownerId))
    .orderBy(asc(tourLists.name));
  if (!lists.length || !isUuid(tourId)) return lists.map((l) => ({ ...l, contains: false }));
  const items = await db
    .select({ listId: tourListItems.listId })
    .from(tourListItems)
    .where(and(eq(tourListItems.tourId, tourId), inArray(tourListItems.listId, lists.map((l) => l.id))));
  const has = new Set(items.map((i) => i.listId));
  return lists.map((l) => ({ ...l, contains: has.has(l.id) }));
}
