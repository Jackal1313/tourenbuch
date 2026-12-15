/**
 * Wetter einer gespeicherten Tour automatisch holen und ablegen (Job `weather.fetch`,
 * Button "Jetzt abrufen"). Manuelle Werte werden nie ueberschrieben.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { getWeather, upsertAutoWeather } from "./db/repos/weather";
import { tourPeaks, tours } from "./db/schema";
import { enqueueJob } from "./jobs/queue";
import { getPeakById } from "./peaks";
import { estimateSummitTime, fetchWeather, pickWeatherLocation, selectWeatherEndpoint } from "./weather";

export type WeatherRefreshResult =
  | { status: "written" }
  | { status: "skipped"; reason: "not-found" | "planned" | "no-date" | "no-location" | "manual" | "no-data" };

export async function refreshTourWeather(
  tourId: string,
  opts: { fetchFn?: typeof fetch; today?: string } = {},
): Promise<WeatherRefreshResult> {
  const [tour] = await db
    .select({
      status: tours.status,
      date: tours.date,
      endDate: tours.endDate,
      startedAt: tours.startedAt,
      durationS: tours.durationS,
      maxAltM: tours.maxAltM,
      startPoint: tours.startPoint,
      profile: tours.profile,
    })
    .from(tours)
    .where(eq(tours.id, tourId))
    .limit(1);
  if (!tour) return { status: "skipped", reason: "not-found" };
  if (tour.status === "planned") return { status: "skipped", reason: "planned" };
  if (!tour.date) return { status: "skipped", reason: "no-date" };

  const existing = await getWeather(tourId);
  if (existing?.source === "manual") return { status: "skipped", reason: "manual" };

  const peaks = await db
    .select({ osmId: tourPeaks.osmId, ele: tourPeaks.ele })
    .from(tourPeaks)
    .where(eq(tourPeaks.tourId, tourId));
  const loc = pickWeatherLocation(tour, peaks, (id) => getPeakById(id));
  if (!loc) return { status: "skipped", reason: "no-location" };
  if (!selectWeatherEndpoint(tour.date, opts.today)) return { status: "skipped", reason: "no-data" };

  const data = await fetchWeather(
    {
      lat: loc.lat,
      lon: loc.lon,
      elevationM: loc.elevationM,
      date: tour.date,
      endDate: tour.endDate,
      at: estimateSummitTime(tour.startedAt, tour.durationS, tour.profile),
    },
    opts.fetchFn,
    opts.today,
  );
  if (!data) return { status: "skipped", reason: "no-data" };
  const written = await upsertAutoWeather({
    tourId,
    date: tour.date,
    lat: loc.lat,
    lon: loc.lon,
    elevationM: loc.elevationM,
    data,
  });
  return written ? { status: "written" } : { status: "skipped", reason: "manual" };
}

/** Plant das automatische Wetter (dedupliziert). Fuer gemachte/abgebrochene Touren mit Datum. */
export async function enqueueWeatherFetch(tour: { id: string; status: string; date: string | null }): Promise<void> {
  if (tour.status === "planned" || !tour.date) return;
  await enqueueJob("weather.fetch", { tourId: tour.id }, { dedupeKey: `weather.fetch:${tour.id}` });
}
