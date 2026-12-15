/**
 * Foto ueber einen geheimen Link (`?thumb=1` = Vorschaubild). Das Foto muss zu einer Tour im
 * Geltungsbereich des Links gehoeren und der Link muss Fotos erlauben; sonst einheitlich 404.
 */
import { NextResponse } from "next/server";
import { getPublicPhoto } from "@/lib/db/repos/public-share";
import { PUBLIC_HEADERS, publicNotFound, resolveOrCount } from "@/lib/public-link-http";
import { getBlobStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ token: string; id: string }> }) {
  const { token, id } = await ctx.params;
  const link = await resolveOrCount(token);
  if (!link) return publicNotFound();
  const photo = await getPublicPhoto(link, id);
  if (!photo) return publicNotFound();
  const wantThumb = new URL(req.url).searchParams.get("thumb") === "1" && photo.thumbKey;
  const key = wantThumb ? photo.thumbKey! : photo.blobKey;
  const bytes = await getBlobStore().get(key);
  if (!bytes) return publicNotFound();
  return new NextResponse(new Uint8Array(bytes), {
    headers: { ...PUBLIC_HEADERS, "content-type": key.endsWith(".jpg") ? "image/jpeg" : "image/webp" },
  });
}
