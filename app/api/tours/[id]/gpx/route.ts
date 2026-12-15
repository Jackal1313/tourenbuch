/** GPX-Download einer Tour (nur wenn der Nutzer sie sehen darf). Original aus dem Blob-Speicher, sonst aus dem vereinfachten Track. */
import { gunzipSync, strFromU8 } from "fflate";
import { NextResponse } from "next/server";
import { toGpx } from "@/lib/gpx";
import { getTourForUser } from "@/lib/db/repos/tours";
import { getCurrentUser } from "@/lib/session";
import { getBlobStore } from "@/lib/storage";

export const dynamic = "force-dynamic";

function slug(title: string): string {
  return (
    title
      .normalize("NFKD")
      .replace(/[̀-ͯ]/g, "")
      .replace(/[^a-zA-Z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 60) || "tour"
  );
}

export async function GET(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await ctx.params;
  const res = await getTourForUser(user.id, id);
  if (!res) return NextResponse.json({ error: "not found" }, { status: 404 });
  const { tour } = res;

  let gpx: string | null = null;
  if (tour.gpxKey) {
    const bytes = await getBlobStore().get(tour.gpxKey);
    if (bytes) gpx = strFromU8(gunzipSync(bytes));
  }
  if (!gpx && tour.track && tour.track.length >= 2) {
    gpx = toGpx(
      tour.track.map(([lon, lat]) => ({ lat, lon })),
      { name: tour.title },
    );
  }
  if (!gpx) return NextResponse.json({ error: "no track" }, { status: 404 });
  return new NextResponse(gpx, {
    headers: {
      "content-type": "application/gpx+xml; charset=utf-8",
      "content-disposition": `attachment; filename="${slug(tour.title)}.gpx"`,
      "cache-control": "private, no-store",
    },
  });
}
