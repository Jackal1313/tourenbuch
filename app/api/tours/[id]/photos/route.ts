/**
 * Foto-Upload: eine Datei pro Request (`image`, optional `thumb`, optional `caption`). Der Client
 * verkleinert vorher (max. 1600 px, WebP); hier werden Besitzer, Typ (Magic Bytes), Groesse und
 * Anzahl serverseitig geprueft. Antwort: `{ id }`.
 */
import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { addTourPhoto, countTourPhotos } from "@/lib/db/repos/photos";
import { getTourForUser } from "@/lib/db/repos/tours";
import { canManageTourPhotos } from "@/lib/authz";
import { BodyTooLargeError, declaredTooLarge, readFormDataLimited } from "@/lib/http-body";
import { MAX_UPLOAD_BODY_BYTES, normalizeCaption, photoExt, sanitizePhotoBytes, validatePhotoUpload } from "@/lib/photos";
import { getCurrentUser } from "@/lib/session";
import { blobKey, getBlobStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

const err = (status: number, message: string) => NextResponse.json({ error: message }, { status });

async function bytesOf(v: FormDataEntryValue | null): Promise<Uint8Array | null> {
  return v instanceof File ? new Uint8Array(await v.arrayBuffer()) : null;
}

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return err(401, "Nicht angemeldet.");
  const { id: tourId } = await ctx.params;
  const found = await getTourForUser(user.id, tourId);
  if (!found) return err(404, "Tour nicht gefunden.");
  if (!canManageTourPhotos(user.id, found.tour)) return err(403, "Nur der Besitzer darf Fotos hinzufügen.");

  // Harte Grenze auch ohne/mit falschem content-length (gestreamt gezaehlt).
  if (declaredTooLarge(req, MAX_UPLOAD_BODY_BYTES)) return err(413, "Foto zu groß.");
  let form: FormData;
  try {
    form = await readFormDataLimited(req, MAX_UPLOAD_BODY_BYTES);
  } catch (e) {
    if (e instanceof BodyTooLargeError) return err(413, "Foto zu groß.");
    return err(400, "Ungültiger Upload.");
  }
  const rawImage = await bytesOf(form.get("image"));
  if (!rawImage) return err(400, "Keine Bilddatei.");
  const rawThumb = await bytesOf(form.get("thumb"));

  const check = validatePhotoUpload({ image: rawImage, thumb: rawThumb, existingCount: await countTourPhotos(tourId) });
  if (!check.ok) return err(check.status, check.message);

  // EXIF/GPS und andere Metadaten aus JPEGs entfernen (Standort darf nicht ueber Fotos abfliessen)
  const image = sanitizePhotoBytes(rawImage, check.mime);
  const thumb = rawThumb && check.thumbMime ? sanitizePhotoBytes(rawThumb, check.thumbMime) : rawThumb;
  if (!image || (rawThumb && !thumb)) return err(400, "Ungültiges JPEG.");

  const num = (k: string) => {
    const n = Number(form.get(k));
    return Number.isInteger(n) && n > 0 && n <= 20_000 ? n : null;
  };
  const photoId = randomUUID();
  const imageKey = blobKey.photo(tourId, `${photoId}.${photoExt(check.mime)}`);
  const thumbKey = thumb && check.thumbMime ? blobKey.photo(tourId, `${photoId}.thumb.${photoExt(check.thumbMime)}`) : null;
  const store = getBlobStore();
  await store.put(imageKey, image, check.mime);
  if (thumbKey && thumb && check.thumbMime) await store.put(thumbKey, thumb, check.thumbMime);

  const res = await addTourPhoto(user.id, tourId, {
    id: photoId,
    blobKey: imageKey,
    thumbKey,
    width: num("width"),
    height: num("height"),
    caption: normalizeCaption(form.get("caption")),
  });
  if (!res.ok) {
    await store.delete(imageKey).catch(() => {});
    if (thumbKey) await store.delete(thumbKey).catch(() => {});
    return res.error === "limit" ? err(409, "Zu viele Fotos bei dieser Tour.") : err(404, "Tour nicht gefunden.");
  }
  return NextResponse.json({ id: res.photo.id }, { status: 201 });
}
