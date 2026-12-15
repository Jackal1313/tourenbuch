/**
 * Auslieferung signierter Blobs - nur fuer `STORAGE_DRIVER=fs`.
 * Berechtigung = gueltige HMAC-Signatur + Ablaufzeit (siehe lib/storage/fs.ts).
 *
 * Bei `STORAGE_DRIVER=s3` (Standard) ist diese Route toter Code: S3 liefert ueber eigene presigned
 * URLs aus, hier wird dann immer 404 geantwortet. Bewusst nicht entfernt, weil der fs-Treiber
 * (Homeserver ohne S3) sie braucht.
 */
import { readFile } from "node:fs/promises";
import { NextResponse, type NextRequest } from "next/server";
import { readBlobContentType, resolveBlobPath, verifyBlobSignature } from "@/lib/storage/fs";
import { fsBaseDir } from "@/lib/storage";

const TYPES: Record<string, string> = {
  ".gz": "application/gzip",
  ".gpx": "application/gpx+xml",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
  ".webp": "image/webp",
};

export async function GET(request: NextRequest, ctx: RouteContext<"/api/blobs/[...key]">) {
  if ((process.env.STORAGE_DRIVER || "s3") !== "fs" || !process.env.AUTH_SECRET) {
    return new NextResponse("Not found", { status: 404 });
  }
  const { key: segments } = await ctx.params;
  const key = segments.join("/");
  const { searchParams } = request.nextUrl;
  if (!verifyBlobSignature(process.env.AUTH_SECRET, key, searchParams.get("exp"), searchParams.get("sig"))) {
    return new NextResponse("Forbidden", { status: 403 });
  }
  let file: string;
  try {
    file = resolveBlobPath(fsBaseDir(), key);
  } catch {
    return new NextResponse("Forbidden", { status: 403 });
  }
  try {
    const data = await readFile(file);
    const ext = key.slice(key.lastIndexOf(".")).toLowerCase();
    return new NextResponse(new Uint8Array(data), {
      headers: {
        "Content-Type": (await readBlobContentType(fsBaseDir(), key)) ?? TYPES[ext] ?? "application/octet-stream",
        "Cache-Control": "private, max-age=300",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return new NextResponse("Not found", { status: 404 });
    throw e;
  }
}
