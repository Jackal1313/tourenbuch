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

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const rows = await listToursForGpxExport(user.id, parseTourFilters(new URL(req.url).searchParams));
  const entries: GpxZipEntry[] = [];
  for (const t of rows) {
    try {
      const gpx = await loadTourGpx(t);
      if (gpx) entries.push({ date: t.date, title: t.title, gpx });
    } catch (e) {
      console.error("[export] GPX nicht lesbar", t.id, e);
    }
  }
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
