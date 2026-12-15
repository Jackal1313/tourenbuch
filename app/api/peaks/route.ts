/** Gipfelsuche fuer die Autocomplete-Felder: `GET /api/peaks?q=gross` (nur angemeldet). */
import { NextResponse } from "next/server";
import { searchPeaks } from "@/lib/peaks";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim().slice(0, 80);
  if (q.length < 2) return NextResponse.json([]);
  return NextResponse.json(
    searchPeaks(q, 10).map((p) => ({ osmId: p.id, name: p.nameDe ?? p.name, ele: p.ele, lat: p.lat, lon: p.lon })),
  );
}
