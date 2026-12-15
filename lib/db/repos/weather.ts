/**
 * Wetter am Tourtag (`tour_weather`). Regel: Werte mit `source = manual` werden nie
 * automatisch ueberschrieben (`upsertAutoWeather` schreibt nur, wenn keine Zeile
 * existiert oder die vorhandene `auto` ist).
 */
import "server-only";
import { and, eq } from "drizzle-orm";
import { tourOwnedBy } from "../../authz";
import type { WeatherData } from "../../weather";
import type { WeatherSymbol } from "../../types";
import { db } from "../index";
import { tours, tourWeather } from "../schema";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export type WeatherRow = typeof tourWeather.$inferSelect;

export async function getWeather(tourId: string): Promise<WeatherRow | null> {
  const [row] = await db.select().from(tourWeather).where(eq(tourWeather.tourId, tourId)).limit(1);
  return row ?? null;
}

export interface AutoWeatherWrite {
  tourId: string;
  date: string;
  lat: number;
  lon: number;
  elevationM: number | null;
  data: WeatherData;
}

/** Schreibt automatisches Wetter. `false`, wenn manuelle Werte vorhanden sind (dann bleibt alles unveraendert). */
export async function upsertAutoWeather(w: AutoWeatherWrite): Promise<boolean> {
  const values = {
    tourId: w.tourId,
    source: "auto" as const,
    date: w.date,
    lat: w.lat,
    lon: w.lon,
    elevationM: w.elevationM,
    tempMin: w.data.tempMin,
    tempMax: w.data.tempMax,
    tempSummitTime: w.data.tempSummitTime,
    precipitationMm: w.data.precipitationMm,
    snowfallCm: w.data.snowfallCm,
    windMaxKmh: w.data.windMaxKmh,
    gustsKmh: w.data.gustsKmh,
    cloudCoverPct: w.data.cloudCoverPct,
    weatherCode: w.data.weatherCode,
    symbol: w.data.symbol,
    freezingLevelM: w.data.freezingLevelM,
    fetchedAt: new Date(),
  };
  const rows = await db
    .insert(tourWeather)
    .values(values)
    .onConflictDoUpdate({
      target: tourWeather.tourId,
      set: values,
      setWhere: eq(tourWeather.source, "auto"),
    })
    .returning({ tourId: tourWeather.tourId });
  return rows.length > 0;
}

export interface ManualWeatherInput {
  symbol: WeatherSymbol | null;
  tempMin: number | null;
  tempMax: number | null;
  windMaxKmh: number | null;
  note: string | null;
}

/** Manuelle Eingabe; nur der Besitzer der Tour. Ersetzt auch automatische Werte. */
export async function saveManualWeather(userId: string, tourId: string, input: ManualWeatherInput): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  const [tour] = await db
    .select({ id: tours.id, date: tours.date })
    .from(tours)
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .limit(1);
  if (!tour) return false;
  const values = {
    tourId,
    source: "manual" as const,
    date: tour.date,
    lat: null,
    lon: null,
    elevationM: null,
    tempMin: input.tempMin,
    tempMax: input.tempMax,
    tempSummitTime: null,
    precipitationMm: null,
    snowfallCm: null,
    windMaxKmh: input.windMaxKmh,
    gustsKmh: null,
    cloudCoverPct: null,
    weatherCode: null,
    symbol: input.symbol,
    freezingLevelM: null,
    note: input.note,
    fetchedAt: null,
  };
  await db.insert(tourWeather).values(values).onConflictDoUpdate({ target: tourWeather.tourId, set: values });
  return true;
}

/** Manuelle/automatische Werte verwerfen (Besitzer), danach kann neu automatisch geholt werden. */
export async function clearWeather(userId: string, tourId: string): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  const [tour] = await db
    .select({ id: tours.id })
    .from(tours)
    .where(and(eq(tours.id, tourId), tourOwnedBy(userId)))
    .limit(1);
  if (!tour) return false;
  await db.delete(tourWeather).where(eq(tourWeather.tourId, tourId));
  return true;
}
