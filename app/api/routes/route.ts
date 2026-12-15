/** Routen-Autocomplete: `GET /api/routes?peakOsmId=123&peakName=...&q=...` (nur angemeldet). */
import { NextResponse } from "next/server";
import { searchRoutes } from "@/lib/db/repos/routes";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const sp = new URL(req.url).searchParams;
  const osm = Number(sp.get("peakOsmId"));
  const peakName = (sp.get("peakName") ?? "").slice(0, 200);
  const q = (sp.get("q") ?? "").slice(0, 100);
  if (!Number.isInteger(osm) && !peakName) return NextResponse.json([]);
  return NextResponse.json(
    await searchRoutes({ peakOsmId: Number.isInteger(osm) && osm > 0 ? osm : null, peakName, q }),
  );
}
