/**
 * Wetter am Tourtag via Open-Meteo (kostenlos, ohne Key). Rein (kein `server-only`, kein DB-Zugriff),
 * `fetch` wird injiziert -> gut testbar.
 *
 * Endpunkt-Wahl je Tourdatum (`selectWeatherEndpoint`):
 *   - heute und Zukunft (bis +15 Tage)       -> forecast API
 *   - bis 5 Tage zurueck                      -> historical-forecast API (zeitnah verfuegbar)
 *   - aelter                                  -> archive API (ERA5, ca. 5 Tage Verzoegerung)
 * Gespeichert/angezeigt werden Tageswerte (bei Mehrtagestouren aggregiert) plus
 * Stundenwerte zur Gipfelzeit, falls bekannt.
 */
import { addDays, berlinTime, daysBetween, todayBerlin, TZ } from "./dates";
import type { WeatherSymbol } from "./types";

export type WeatherEndpoint = "forecast" | "historical-forecast" | "archive";

export const WEATHER_ENDPOINT_URLS: Record<WeatherEndpoint, string> = {
  forecast: "https://api.open-meteo.com/v1/forecast",
  "historical-forecast": "https://historical-forecast-api.open-meteo.com/v1/forecast",
  archive: "https://archive-api.open-meteo.com/v1/archive",
};

/** Ab so vielen Tagen in der Vergangenheit liefert nur noch die Archive-API (ERA5). */
export const ARCHIVE_AFTER_DAYS = 5;
/** Vorhersage reicht 16 Tage (heute + 15). */
export const FORECAST_MAX_DAYS_AHEAD = 15;

/** `null`, wenn fuer das Datum keine Daten zu bekommen sind (zu weit in der Zukunft). */
export function selectWeatherEndpoint(date: string, today: string = todayBerlin()): WeatherEndpoint | null {
  const diff = daysBetween(today, date); // > 0 Zukunft
  if (diff > FORECAST_MAX_DAYS_AHEAD) return null;
  if (diff >= 0) return "forecast";
  if (-diff <= ARCHIVE_AFTER_DAYS) return "historical-forecast";
  return "archive";
}

export interface WeatherQuery {
  lat: number;
  lon: number;
  /** Hoehe des Orts in m (Open-Meteo korrigiert damit Temperaturen). */
  elevationM?: number | null;
  date: string;
  /** Letzter Tag bei Mehrtagestouren. */
  endDate?: string | null;
  /** Zeitpunkt, fuer den Stundenwerte (Gipfelzeit) geholt werden. */
  at?: Date | null;
}

export interface WeatherData {
  endpoint: WeatherEndpoint;
  tempMin: number | null;
  tempMax: number | null;
  tempSummitTime: number | null;
  precipitationMm: number | null;
  snowfallCm: number | null;
  windMaxKmh: number | null;
  gustsKmh: number | null;
  cloudCoverPct: number | null;
  weatherCode: number | null;
  symbol: WeatherSymbol | null;
  freezingLevelM: number | null;
}

const DAILY_VARS = [
  "temperature_2m_max",
  "temperature_2m_min",
  "precipitation_sum",
  "snowfall_sum",
  "wind_speed_10m_max",
  "wind_gusts_10m_max",
  "weather_code",
  "cloud_cover_mean",
];
const HOURLY_VARS = ["temperature_2m", "freezing_level_height", "weather_code"];

export function buildWeatherUrl(q: WeatherQuery, today: string = todayBerlin()): string | null {
  const endpoint = selectWeatherEndpoint(q.date, today);
  if (!endpoint) return null;
  const end = q.endDate && q.endDate > q.date ? q.endDate : q.date;
  const params = new URLSearchParams({
    latitude: q.lat.toFixed(4),
    longitude: q.lon.toFixed(4),
    start_date: q.date,
    end_date: end,
    daily: DAILY_VARS.join(","),
    hourly: HOURLY_VARS.join(","),
    timezone: TZ,
    wind_speed_unit: "kmh",
  });
  if (q.elevationM != null && Number.isFinite(q.elevationM)) params.set("elevation", String(Math.round(q.elevationM)));
  return `${WEATHER_ENDPOINT_URLS[endpoint]}?${params.toString()}`;
}

type Num = number | null | undefined;
interface OpenMeteoResponse {
  daily?: Record<string, Num[] | string[]> & { time?: string[] };
  hourly?: Record<string, Num[] | string[]> & { time?: string[] };
}

const nums = (a: unknown): number[] => (Array.isArray(a) ? (a.filter((v) => typeof v === "number" && Number.isFinite(v)) as number[]) : []);
const round1 = (n: number) => Math.round(n * 10) / 10;
const maxOf = (a: number[]) => (a.length ? Math.max(...a) : null);
const minOf = (a: number[]) => (a.length ? Math.min(...a) : null);
const sumOf = (a: number[]) => (a.length ? round1(a.reduce((x, y) => x + y, 0)) : null);

/** Open-Meteo-Antwort -> Wettertabellen-Werte. Rein, getestet. */
export function mapOpenMeteoResponse(json: OpenMeteoResponse, endpoint: WeatherEndpoint, at?: Date | null): WeatherData | null {
  const d = json.daily;
  if (!d || !d.time?.length) return null;
  const mean = (a: number[]) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);

  const codes = nums(d.weather_code);
  // Mehrtagestour: der "schlimmste" (hoechste) Wettercode des Zeitraums
  const weatherCode = codes.length ? Math.max(...codes) : null;
  const cloud = mean(nums(d.cloud_cover_mean));

  const out: WeatherData = {
    endpoint,
    tempMin: minOf(nums(d.temperature_2m_min)),
    tempMax: maxOf(nums(d.temperature_2m_max)),
    tempSummitTime: null,
    precipitationMm: sumOf(nums(d.precipitation_sum)),
    snowfallCm: sumOf(nums(d.snowfall_sum)),
    windMaxKmh: maxOf(nums(d.wind_speed_10m_max)),
    gustsKmh: maxOf(nums(d.wind_gusts_10m_max)),
    cloudCoverPct: cloud == null ? null : Math.round(cloud),
    weatherCode,
    symbol: weatherCode == null ? null : symbolForWeatherCode(weatherCode),
    freezingLevelM: null,
  };

  const h = json.hourly;
  const times = (h?.time as string[] | undefined) ?? [];
  if (h && times.length) {
    const temps = h.temperature_2m as Num[] | undefined;
    const frz = h.freezing_level_height as Num[] | undefined;
    if (at) {
      const key = berlinHourKey(at);
      const i = times.indexOf(key);
      if (i >= 0) {
        const t = temps?.[i];
        if (typeof t === "number") out.tempSummitTime = round1(t);
        const f = frz?.[i];
        if (typeof f === "number") out.freezingLevelM = Math.round(f);
      }
    }
    if (out.freezingLevelM == null && frz) {
      // Tagesmittel zwischen 8 und 16 Uhr
      const vals = nums(times.map((t, i) => (/T(0[89]|1[0-6]):/.test(t) ? frz[i] : null)));
      const m = mean(vals);
      if (m != null) out.freezingLevelM = Math.round(m);
    }
  }
  return out;
}

/** `2026-07-01T08:00` (volle Stunde, Berliner Ortszeit) wie Open-Meteo sie liefert. */
export function berlinHourKey(at: Date): string {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
  const hour = berlinTime(at).slice(0, 2);
  return `${date}T${hour}:00`;
}

export class WeatherFetchError extends Error {
  constructor(
    message: string,
    public readonly status?: number,
  ) {
    super(message);
    this.name = "WeatherFetchError";
  }
}

/** Holt das Wetter. `null`, wenn fuer das Datum keine Daten verfuegbar sind. Wirft `WeatherFetchError`. */
export async function fetchWeather(
  q: WeatherQuery,
  fetchFn: typeof fetch = fetch,
  today: string = todayBerlin(),
): Promise<WeatherData | null> {
  const url = buildWeatherUrl(q, today);
  const endpoint = selectWeatherEndpoint(q.date, today);
  if (!url || !endpoint) return null;
  let res: Response;
  try {
    res = await fetchFn(url, { headers: { accept: "application/json" } });
  } catch (e) {
    throw new WeatherFetchError(`Open-Meteo nicht erreichbar: ${(e as Error).message}`);
  }
  if (!res.ok) throw new WeatherFetchError(`Open-Meteo antwortete mit ${res.status}`, res.status);
  const json = (await res.json()) as OpenMeteoResponse;
  return mapOpenMeteoResponse(json, endpoint, q.at);
}

/** Letzter Tag, fuer den noch eine Vorhersage moeglich ist. */
export function lastForecastDate(today: string = todayBerlin()): string {
  return addDays(today, FORECAST_MAX_DAYS_AHEAD);
}

// ---------------------------------------------------------------------------
// Wettercode -> Symbol / Text (WMO-Codes)
// ---------------------------------------------------------------------------

export function symbolForWeatherCode(code: number): WeatherSymbol {
  if (code <= 1) return "sunny";
  if (code === 2) return "partly_cloudy";
  if (code === 3) return "cloudy";
  if (code === 45 || code === 48) return "fog";
  if (code >= 95) return "storm";
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return "snow";
  if (code >= 51) return "rain"; // 51-67 Niesel/Regen, 80-82 Schauer
  return "cloudy";
}

const CODE_LABELS: Record<number, string> = {
  0: "Klar",
  1: "Überwiegend klar",
  2: "Teils bewölkt",
  3: "Bedeckt",
  45: "Nebel",
  48: "Reifnebel",
  51: "Leichter Nieselregen",
  53: "Nieselregen",
  55: "Starker Nieselregen",
  56: "Gefrierender Nieselregen",
  57: "Starker gefrierender Nieselregen",
  61: "Leichter Regen",
  63: "Regen",
  65: "Starkregen",
  66: "Gefrierender Regen",
  67: "Starker gefrierender Regen",
  71: "Leichter Schneefall",
  73: "Schneefall",
  75: "Starker Schneefall",
  77: "Schneegriesel",
  80: "Leichte Regenschauer",
  81: "Regenschauer",
  82: "Heftige Regenschauer",
  85: "Leichte Schneeschauer",
  86: "Starke Schneeschauer",
  95: "Gewitter",
  96: "Gewitter mit Hagel",
  99: "Starkes Gewitter mit Hagel",
};

export function weatherCodeLabel(code: number | null | undefined): string {
  if (code == null) return "";
  return CODE_LABELS[code] ?? "Unbekannt";
}

// ---------------------------------------------------------------------------
// Ort und Zeitpunkt fuer die Abfrage
// ---------------------------------------------------------------------------

export interface WeatherLocation {
  lat: number;
  lon: number;
  elevationM: number | null;
}

/**
 * Ort der Wetterabfrage: hoechster Gipfel der Tour (mit Koordinaten), sonst Startpunkt
 * (Hoehe: hoechster Trackpunkt, falls bekannt). `null` -> keine automatische Abfrage moeglich.
 */
export function pickWeatherLocation(
  tour: { startPoint: [number, number] | null; maxAltM: number | null },
  peaks: { osmId: number | null; ele: number | null }[],
  lookup: (osmId: number) => { lat: number; lon: number; ele: number | null } | null,
): WeatherLocation | null {
  let best: WeatherLocation | null = null;
  for (const p of peaks) {
    if (!p.osmId) continue;
    const hit = lookup(p.osmId);
    if (!hit) continue;
    const ele = p.ele ?? hit.ele;
    if (!best || (ele ?? -1) > (best.elevationM ?? -1)) best = { lat: hit.lat, lon: hit.lon, elevationM: ele };
  }
  if (best) return best;
  if (tour.startPoint) return { lat: tour.startPoint[1], lon: tour.startPoint[0], elevationM: tour.maxAltM };
  return null;
}

/**
 * Geschaetzte Gipfelzeit: Startzeit + Anteil der Strecke bis zum hoechsten Punkt (aus dem
 * Hoehenprofil) * Dauer. Ohne Profil die Mitte, ohne Dauer/Startzeit `null`.
 */
export function estimateSummitTime(
  startedAt: Date | null,
  durationS: number | null,
  profile: { points: [number, number][] } | null,
): Date | null {
  if (!startedAt || !durationS) return null;
  let fraction = 0.5;
  if (profile && profile.points.length > 1) {
    const total = profile.points[profile.points.length - 1]![0];
    let best = profile.points[0]!;
    for (const p of profile.points) if (p[1] > best[1]) best = p;
    if (total > 0) fraction = best[0] / total;
  }
  return new Date(startedAt.getTime() + fraction * durationS * 1000);
}
