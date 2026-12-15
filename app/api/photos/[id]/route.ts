/**
 * Auslieferung eines Tourfotos (`?thumb=1` = Vorschaubild). Berechtigung: Session und die Tour
 * des Fotos muss fuer den Nutzer lesbar sein (`lib/authz.ts`, `canViewTourPhoto`). Nie oeffentlich
 * cachebar; der Service Worker cached diese Route nicht.
 */
import { NextResponse } from "next/server";
import { getPhotoForUser } from "@/lib/db/repos/photos";
import { getCurrentUser } from "@/lib/session";
import { getBlobStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return new NextResponse("Unauthorized", { status: 401 });
  const { id } = await ctx.params;
  const photo = await getPhotoForUser(user.id, id);
  if (!photo) return new NextResponse("Not found", { status: 404 });
  const wantThumb = new URL(req.url).searchParams.get("thumb") === "1" && photo.thumbKey;
  const key = wantThumb ? photo.thumbKey! : photo.blobKey;
  const bytes = await getBlobStore().get(key);
  if (!bytes) return new NextResponse("Not found", { status: 404 });
  return new NextResponse(new Uint8Array(bytes), {
    headers: {
      "content-type": key.endsWith(".jpg") ? "image/jpeg" : "image/webp",
      "cache-control": "private, no-store",
      "x-content-type-options": "nosniff",
    },
  });
}
