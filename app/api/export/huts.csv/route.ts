/**
 * CSV-Export der eigenen Huettenbesuche: UTF-8 mit BOM, `;`-getrennt.
 * Nur eigene Besuche; Besuche anderer (ueber geteilte Touren) werden nie exportiert.
 */
import { NextResponse } from "next/server";
import { listVisitsForExport } from "@/lib/db/repos/huts";
import { hutVisitsToCsv } from "@/lib/hut-csv";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const csv = hutVisitsToCsv(await listVisitsForExport(user.id));
  const stamp = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="huettenbesuche-${stamp}.csv"`,
      "cache-control": "private, no-store",
    },
  });
}
