/** GPX einer Tour (nur fuer angemeldete Nutzer): Original aus dem Blob-Speicher, sonst aus dem vereinfachten Track. */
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
  return trackOnlyGpx(tour);
}

/** GPX nur aus dem gespeicherten (vereinfachten) Track: nur Name, keine Zeitstempel/Extensions/Geraet. */
function trackOnlyGpx(tour: Pick<TourRow, "title" | "track">): string | null {
  if (tour.track && tour.track.length >= 2) {
    return toGpx(
      tour.track.map(([lon, lat]) => ({ lat, lon })),
      { name: tour.title },
    );
  }
  return null;
}

/**
 * GPX fuer oeffentliche Links: NIE die Original-Datei (kann Zeitstempel, Herzfrequenz, Geraet,
 * Ersteller, Extensions enthalten), sondern immer der gespeicherte Track mit nur dem Namen.
 */
export function buildPublicTourGpx(tour: Pick<TourRow, "title" | "track">): string | null {
  return trackOnlyGpx(tour);
}
