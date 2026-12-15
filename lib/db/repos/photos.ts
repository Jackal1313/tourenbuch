/**
 * Tourfotos. Lesen folgt der Tour (`tourReadableBy`), Schreiben nur der Tour-Besitzer
 * (`canManageTourPhotos` / `tourOwnedBy`). Blobs liegen im BlobStore (`lib/storage`).
 */
import "server-only";
import { and, asc, count, eq } from "drizzle-orm";
import { tourOwnedBy, tourReadableBy } from "../../authz";
import { MAX_PHOTOS_PER_TOUR } from "../../photos";
import { db } from "../index";
import { tourPhotos, tours } from "../schema";

export type PhotoRow = typeof tourPhotos.$inferSelect;
export type PhotoView = Pick<PhotoRow, "id" | "tourId" | "width" | "height" | "caption" | "takenAt" | "sortOrder" | "createdAt"> & { hasThumb: boolean };

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Fotos einer Tour, falls der Nutzer die Tour sehen darf (sonst leer). Keine Blob-Schluessel nach aussen. */
export async function listTourPhotos(userId: string, tourId: string): Promise<PhotoView[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({ photo: tourPhotos })
    .from(tourPhotos)
    .innerJoin(tours, eq(tours.id, tourPhotos.tourId))
    .where(and(eq(tourPhotos.tourId, tourId), tourReadableBy(userId)))
    .orderBy(asc(tourPhotos.sortOrder), asc(tourPhotos.createdAt));
  return rows.map(({ photo: p }) => ({
    id: p.id,
    tourId: p.tourId,
    width: p.width,
    height: p.height,
    caption: p.caption,
    takenAt: p.takenAt,
    sortOrder: p.sortOrder,
    createdAt: p.createdAt,
    hasThumb: p.thumbKey != null,
  }));
}

/** Foto samt Schluesseln, falls die zugehoerige Tour fuer `userId` lesbar ist; sonst null. */
export async function getPhotoForUser(userId: string, photoId: string): Promise<PhotoRow | null> {
  if (!isUuid(photoId)) return null;
  const [row] = await db
    .select({ photo: tourPhotos })
    .from(tourPhotos)
    .innerJoin(tours, eq(tours.id, tourPhotos.tourId))
    .where(and(eq(tourPhotos.id, photoId), tourReadableBy(userId)))
    .limit(1);
  return row?.photo ?? null;
}

export async function countTourPhotos(tourId: string): Promise<number> {
  const [r] = await db.select({ n: count() }).from(tourPhotos).where(eq(tourPhotos.tourId, tourId));
  return r?.n ?? 0;
}

export interface NewPhoto {
  id: string;
  blobKey: string;
  thumbKey: string | null;
  width: number | null;
  height: number | null;
  caption: string | null;
}

export type AddPhotoResult = { ok: true; photo: PhotoRow } | { ok: false; error: "not_found" | "limit" };

/** Foto-Zeile anlegen; nur Besitzer, hoechstens `MAX_PHOTOS_PER_TOUR` je Tour (Tour-Zeile wird gesperrt). */
export async function addTourPhoto(userId: string, tourId: string, data: NewPhoto): Promise<AddPhotoResult> {
  if (!isUuid(tourId)) return { ok: false, error: "not_found" };
  return db.transaction(async (tx) => {
    const [tour] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
      .for("update")
      .limit(1);
    if (!tour) return { ok: false, error: "not_found" } as const;
    const [{ n } = { n: 0 }] = await tx.select({ n: count() }).from(tourPhotos).where(eq(tourPhotos.tourId, tourId));
    if (n >= MAX_PHOTOS_PER_TOUR) return { ok: false, error: "limit" } as const;
    const [photo] = await tx
      .insert(tourPhotos)
      .values({ ...data, tourId, uploadedBy: userId, sortOrder: n })
      .returning();
    return { ok: true, photo: photo! } as const;
  });
}

/** Unterschrift aendern; nur Besitzer der Tour. */
export async function updatePhotoCaption(userId: string, photoId: string, caption: string | null): Promise<boolean> {
  if (!isUuid(photoId)) return false;
  const [own] = await db
    .select({ id: tourPhotos.id })
    .from(tourPhotos)
    .innerJoin(tours, eq(tours.id, tourPhotos.tourId))
    .where(and(eq(tourPhotos.id, photoId), tourOwnedBy(userId)))
    .limit(1);
  if (!own) return false;
  await db.update(tourPhotos).set({ caption }).where(eq(tourPhotos.id, photoId));
  return true;
}

/** Foto loeschen; nur Besitzer der Tour. Liefert die Blob-Schluessel zum Aufraeumen oder null. */
export async function deleteTourPhoto(userId: string, photoId: string): Promise<{ blobKey: string; thumbKey: string | null } | null> {
  if (!isUuid(photoId)) return null;
  const [own] = await db
    .select({ photo: tourPhotos })
    .from(tourPhotos)
    .innerJoin(tours, eq(tours.id, tourPhotos.tourId))
    .where(and(eq(tourPhotos.id, photoId), tourOwnedBy(userId)))
    .limit(1);
  if (!own) return null;
  await db.delete(tourPhotos).where(eq(tourPhotos.id, photoId));
  return { blobKey: own.photo.blobKey, thumbKey: own.photo.thumbKey };
}

/** Alle Blob-Schluessel der Fotos einer Tour (vor dem Loeschen der Tour sammeln). */
export async function listPhotoBlobKeys(tourId: string): Promise<string[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db.select({ blobKey: tourPhotos.blobKey, thumbKey: tourPhotos.thumbKey }).from(tourPhotos).where(eq(tourPhotos.tourId, tourId));
  return rows.flatMap((r) => (r.thumbKey ? [r.blobKey, r.thumbKey] : [r.blobKey]));
}
