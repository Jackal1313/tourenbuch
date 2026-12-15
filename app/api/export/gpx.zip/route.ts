/**
 * GPX-Sammelexport als ZIP: alle fuer den Nutzer sichtbaren (und wie beim CSV-Export gefilterten)
 * Touren mit Track. Dateinamen `datum-titel.gpx`. Hoechstens `GPX_EXPORT_MAX_TOURS` Touren.
 */
import { NextResponse } from "next/server";
import { GPX_EXPORT_MAX_TOURS, listToursForGpxExport } from "@/lib/db/repos/tours";
import { buildGpxZip, type GpxZipEntry } from "@/lib/gpx-zip";
import { getCurrentUser } from "@/lib/session";
import { loadTourGpx } from "@/lib/tour-gpx";
import { parseTourFilters } from "@/lib/tour-filters";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Originale gleichzeitig aus dem Blob-Speicher laden (begrenzt, schont Speicher und S3). */
const LOAD_CONCURRENCY = 6;

/** `fn` fuer alle Elemente mit hoechstens `limit` gleichzeitigen Aufrufen; Reihenfolge bleibt erhalten. */
async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await listToursForGpxExport(user.id, parseTourFilters(new URL(req.url).searchParams));
  const loaded = await mapLimit(rows, LOAD_CONCURRENCY, async (t): Promise<GpxZipEntry | null> => {
    try {
      const gpx = await loadTourGpx(t);
      return gpx ? { date: t.date, title: t.title, gpx } : null;
    } catch (e) {
      console.error("[export] GPX nicht lesbar", t.id, e);
      return null;
    }
  });
  const entries = loaded.filter((e): e is GpxZipEntry => e !== null);
  if (!entries.length) return NextResponse.json({ error: "no tracks" }, { status: 404 });
  const { zip } = buildGpxZip(entries);
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(new Uint8Array(zip), {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="touren-gpx-${stamp}.zip"`,
      "cache-control": "private, no-store",
      "x-tour-count": String(entries.length),
      "x-truncated": rows.length >= GPX_EXPORT_MAX_TOURS ? "1" : "0",
    },
  });
}
