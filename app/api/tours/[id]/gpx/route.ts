/** GPX-Download einer Tour (nur wenn der Nutzer sie sehen darf). Original aus dem Blob-Speicher, sonst aus dem vereinfachten Track. */
import { NextResponse } from "next/server";
import { getTourForUser } from "@/lib/db/repos/tours";
import { slugify } from "@/lib/gpx-zip";
import { getCurrentUser } from "@/lib/session";
import { loadTourGpx } from "@/lib/tour-gpx";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const res = await getTourForUser(user.id, id);
  if (!res) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { tour } = res;

  const gpx = await loadTourGpx(tour);
  if (!gpx) return NextResponse.json({ error: "no track" }, { status: 404 });
  return new NextResponse(gpx, {
    headers: {
      "content-type": "application/gpx+xml; charset=utf-8",
      "content-disposition": `attachment; filename="${slugify(tour.title)}.gpx"`,
      "cache-control": "private, no-store",
    },
  });
}
