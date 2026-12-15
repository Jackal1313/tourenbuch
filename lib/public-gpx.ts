/** GPX-Antwort fuer geheime Links (gemeinsam fuer Tour- und Listen-Links). */
import "server-only";
import { NextResponse } from "next/server";
import { getPublicGpxTour } from "@/lib/db/repos/public-share";
import { slugify } from "@/lib/gpx-zip";
import { PUBLIC_HEADERS, publicNotFound, resolveOrCount } from "@/lib/public-link-http";
import { loadTourGpx } from "@/lib/tour-gpx";

/** `tourId` null = Tour des Tour-Links. */
export async function publicGpxResponse(token: string, tourId: string | null): Promise<NextResponse> {
  const link = await resolveOrCount(token);
  if (!link) return publicNotFound();
  const id = tourId ?? (link.kind === "tour" ? link.tourId : null);
  if (!id || (link.kind === "tour" && id !== link.tourId)) return publicNotFound();
  const tour = await getPublicGpxTour(link, id);
  if (!tour) return publicNotFound();
  const gpx = await loadTourGpx({ title: tour.title, gpxKey: tour.gpxKey, track: tour.track });
  if (!gpx) return publicNotFound();
  return new NextResponse(gpx, {
    headers: {
      ...PUBLIC_HEADERS,
      "content-type": "application/gpx+xml; charset=utf-8",
      "content-disposition": `attachment; filename="${slugify(tour.title)}.gpx"`,
    },
  });
}
