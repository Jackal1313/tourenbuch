/**
 * Duenner Strava-API-Client. Jede Anfrage:
 *   1. prueft vorher das Rate-Limit-Budget (`assertStravaBudget`)
 *   2. wertet danach X-RateLimit-* aus und speichert die Auslastung
 *   3. uebersetzt Fehler: 429 -> StravaRateLimitError, 401 -> StravaAuthError,
 *      404 -> StravaNotFoundError, sonst StravaApiError (wiederholbar bei 5xx/Netzwerk)
 * Tokens/Secrets landen nie in Fehlermeldungen oder Logs.
 */
import "server-only";
import { STRAVA_API_BASE } from "./config";
import {
  assertStravaBudget,
  markStravaExhausted,
  parseRateLimitHeaders,
  recordStravaUsage,
  retryAtFor,
  StravaRateLimitError,
} from "./rate-limit";

export class StravaApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "StravaApiError";
  }
}

/** Token ungueltig/widerrufen -> Nutzer muss neu verbinden. */
export class StravaAuthError extends StravaApiError {
  constructor(message = "Strava-Autorisierung ungueltig") {
    super(401, message);
    this.name = "StravaAuthError";
  }
}

export class StravaNotFoundError extends StravaApiError {
  constructor(message = "Strava-Ressource nicht gefunden") {
    super(404, message);
    this.name = "StravaNotFoundError";
  }
}

/** Nimmt die Rate-Limit-Header einer Antwort auf und behandelt 429. */
export async function handleRateLimitResponse(res: Response, now = new Date()): Promise<void> {
  const usage = parseRateLimitHeaders(res.headers);
  if (usage) await recordStravaUsage(usage, now);
  if (res.status === 429) {
    const window = usage && usage.daily >= 1 ? "daily" : "short";
    if (!usage) await markStravaExhausted("short", now);
    throw new StravaRateLimitError(retryAtFor(window, now), "Strava-Rate-Limit erreicht (429)");
  }
}

/** GET auf die Strava-API mit Bearer-Token. Liefert das geparste JSON. */
export async function stravaGet<T>(accessToken: string, path: string, query: Record<string, string | number> = {}): Promise<T> {
  await assertStravaBudget();
  const url = new URL(`${STRAVA_API_BASE}${path}`);
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, String(v));
  let res: Response;
  try {
    res = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}`, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    throw new StravaApiError(0, `Strava nicht erreichbar (${(e as Error).name})`);
  }
  await handleRateLimitResponse(res);
  if (res.status === 401) throw new StravaAuthError();
  if (res.status === 404) throw new StravaNotFoundError();
  if (!res.ok) throw new StravaApiError(res.status, `Strava-Antwort ${res.status} fuer ${path.replace(/\d+/g, ":id")}`);
  return (await res.json()) as T;
}

// ---------------------------------------------------------------------------
// Typen der verwendeten Strava-Antworten (nur benoetigte Felder)
// ---------------------------------------------------------------------------

export interface StravaSummaryActivity {
  id: number;
  name: string;
  type?: string;
  sport_type?: string;
  start_date: string;
  distance?: number;
  total_elevation_gain?: number;
  moving_time?: number;
  elapsed_time?: number;
  elev_high?: number;
  manual?: boolean;
  start_latlng?: [number, number] | [] | null;
  map?: { summary_polyline?: string | null; polyline?: string | null } | null;
  /** Besitzer der Aktivitaet (bei /activities/:id immer vorhanden). */
  athlete?: { id: number } | null;
}

export interface StravaStream<T> {
  data: T[];
}

export interface StravaStreamSet {
  latlng?: StravaStream<[number, number]>;
  altitude?: StravaStream<number>;
  time?: StravaStream<number>;
}

export interface StravaTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_at: number;
  athlete?: { id: number; firstname?: string; lastname?: string };
}
