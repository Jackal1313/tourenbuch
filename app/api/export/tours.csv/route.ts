/**
 * CSV-Export der gefilterten Tourenliste (gleiche Query-Parameter wie `/tours`):
 * UTF-8 mit BOM, `;`-getrennt, `?decimal=comma` fuer Dezimalkomma.
 */
import { NextResponse } from "next/server";
import { listToursForExport } from "@/lib/db/repos/tours";
import { getCurrentUser } from "@/lib/session";
import { toursToCsv } from "@/lib/tour-csv";
import { parseTourFilters } from "@/lib/tour-filters";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const rows = await listToursForExport(user.id, parseTourFilters(params));
  const csv = toursToCsv(rows, { decimalComma: params.get("decimal") === "comma" });
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="touren-${stamp}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
