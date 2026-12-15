/**
 * Wunschliste: Gipfel, Routen oder Notizen, die man machen moechte. Strikt persoenlich
 * (`wishlist.user_id`); jede Funktion arbeitet nur auf Eintraegen des Anfragenden.
 * Ein Eintrag laesst sich in eine geplante Tour umwandeln (`convertWishToTour`).
 */
import "server-only";
import { and, asc, desc, eq, isNull, sql } from "drizzle-orm";
import { canEditWishlistItem } from "../../authz";
import { getPeakById } from "../../peaks";
import type { TourType } from "../../types";
import { db } from "../index";
import { tours, wishlist } from "../schema";
import { saveTourWithRelations } from "./tours";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export type WishRow = typeof wishlist.$inferSelect;

export interface WishInput {
  title: string;
  peakOsmId?: number | null;
  peakName?: string | null;
  routeText?: string | null;
  type?: TourType | null;
  sourceUrl?: string | null;
  notes?: string | null;
  priority?: number | null;
}

/** Offene Wuensche zuerst (nach Prioritaet, dann neu), umgewandelte am Ende. */
export async function listWishes(userId: string): Promise<WishRow[]> {
  return db
    .select()
    .from(wishlist)
    .where(eq(wishlist.userId, userId))
    .orderBy(sql`(${wishlist.tourId} is not null)`, asc(wishlist.priority), desc(wishlist.createdAt));
}

export async function addWish(userId: string, input: WishInput): Promise<WishRow> {
  const [row] = await db
    .insert(wishlist)
    .values({
      userId,
      title: input.title.trim(),
      peakOsmId: input.peakOsmId ?? null,
      peakName: input.peakName?.trim() || null,
      routeText: input.routeText?.trim() || null,
      type: input.type ?? null,
      sourceUrl: input.sourceUrl?.trim() || null,
      notes: input.notes?.trim() || null,
      priority: input.priority ?? null,
    })
    .returning();
  return row!;
}

export async function deleteWish(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const rows = await db.delete(wishlist).where(and(eq(wishlist.id, id), eq(wishlist.userId, userId))).returning({ id: wishlist.id });
  return rows.length > 0;
}

/**
 * Wunsch in eine geplante Tour umwandeln (Status `planned`, ohne Datum, privat). Der Wunsch
 * bleibt als erledigt verknuepft (`tour_id`). Liefert die neue Tour-ID oder null.
 */
export async function convertWishToTour(userId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const [wish] = await db.select().from(wishlist).where(and(eq(wishlist.id, id), eq(wishlist.userId, userId), isNull(wishlist.tourId))).limit(1);
  if (!wish || !canEditWishlistItem(userId, wish)) return null;
  const peak = wish.peakOsmId ? getPeakById(wish.peakOsmId) : null;
  const peakName = wish.peakName ?? peak?.nameDe ?? peak?.name ?? null;
  const tour = await saveTourWithRelations(userId, null, {
    fields: {
      title: wish.title,
      status: "planned",
      type: wish.type ?? "mountain_hike",
      sourceUrl: wish.sourceUrl,
      notes: wish.notes,
      visibility: "private",
      maxAltM: peak?.ele ?? null,
    },
    difficulties: [],
    peaks: peakName
      ? [{ osmId: wish.peakOsmId, name: peakName, ele: peak?.ele ?? null, up: wish.routeText ? { name: wish.routeText, routeId: wish.routeId } : null }]
      : [],
  });
  if (!tour) return null;
  // Bedingt verknuepfen: bei parallelem Umwandeln gewinnt nur ein Aufruf, die zweite Tour wird verworfen.
  const [claimed] = await db
    .update(wishlist)
    .set({ tourId: tour.id })
    .where(and(eq(wishlist.id, wish.id), eq(wishlist.userId, userId), isNull(wishlist.tourId)))
    .returning({ id: wishlist.id });
  if (!claimed) {
    await db.delete(tours).where(and(eq(tours.id, tour.id), eq(tours.ownerId, userId)));
    const [current] = await db.select({ tourId: wishlist.tourId }).from(wishlist).where(and(eq(wishlist.id, wish.id), eq(wishlist.userId, userId))).limit(1);
    return current?.tourId ?? null;
  }
  return tour.id;
}
