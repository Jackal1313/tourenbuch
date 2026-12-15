/** GPX einer Tour: Original aus dem Blob-Speicher, sonst aus dem vereinfachten Track. */
import "server-only";
import { gunzipSync, strFromU8 } from "fflate";
import { toGpx } from "./gpx";
import type { TourRow } from "./db/repos/tours";
import { getBlobStore } from "./storage";

export async function loadTourGpx(tour: Pick<TourRow, "title" | "gpxKey" | "track">): Promise<string | null> {
  if (tour.gpxKey) {
    const bytes = await getBlobStore().get(tour.gpxKey);
    if (bytes) return strFromU8(gunzipSync(bytes));
  }
  if (tour.track && tour.track.length >= 2) {
    return toGpx(
      tour.track.map(([lon, lat]) => ({ lat, lon })),
      { name: tour.title },
    );
  }
  return null;
}
