/**
 * Alle nicht besuchten Gipfel fuer die Gipfelbuch-Karte (Clustering im Browser), kompakt:
 * `peaks` = [OSM-ID, lat, lon, Hoehe|null, Elterngipfel|null, Name], `ideas` = OSM-ID -> Tour-ID einer eigenen Idee.
 * Parameter wie `/peaks` (`minEle`, `rank`, `q`).
 */
import { NextResponse } from "next/server";
import { listOwnIdeaPeaks, listOwnPeakBookRows } from "@/lib/db/repos/stats";
import { buildIdeaIndex, ideaTourIdFor, parseUnvisitedParams, peakKey } from "@/lib/peak-book";
import { listUnvisitedPeaks } from "@/lib/peaks";
import { getCurrentUser } from "@/lib/session";

export const dynamic = "force-dynamic";

export type UnvisitedMapData = {
  total: number;
  peaks: [id: number, lat: number, lon: number, ele: number | null, parent: string | null, name: string][];
  ideas: Record<string, string>;
};

export async function GET(req: Request) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const params = new URL(req.url).searchParams;
  const { minEle, mainOnly, q } = parseUnvisitedParams((k) => params.get(k));
  const [rows, ideaRows] = await Promise.all([listOwnPeakBookRows(user.id), listOwnIdeaPeaks(user.id)]);
  const { peaks, total } = listUnvisitedPeaks({ visitedKeys: new Set(rows.map((r) => peakKey(r))), minEle, mainOnly, query: q, limit: Number.MAX_SAFE_INTEGER });
  const index = buildIdeaIndex(ideaRows);
  const ideas: Record<string, string> = {};
  for (const p of peaks) {
    const t = ideaTourIdFor(index, p);
    if (t) ideas[p.id] = t;
  }
  const data: UnvisitedMapData = {
    total,
    peaks: peaks.map((p) => [p.id, p.lat, p.lon, p.ele, p.rank.role === "sub" ? (p.rank.parent?.name ?? null) : null, p.name]),
    ideas,
  };
  return NextResponse.json(data, { headers: { "cache-control": "private, no-store" } });
}
