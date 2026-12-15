/**
 * Strava-Rate-Limits (gelten je API-Anwendung, nicht je Nutzer):
 *   X-RateLimit-Limit / -Usage          "<15-Minuten>,<Tag>"   (alle Anfragen)
 *   X-ReadRateLimit-Limit / -Usage      "<15-Minuten>,<Tag>"   (lesende Anfragen)
 * 15-Minuten-Fenster beginnen um :00/:15/:30/:45 UTC, das Tagesfenster um 0:00 UTC.
 *
 * Nach jeder Antwort wird die hoechste Auslastung je Fenster (in Promille) in `rate_limits`
 * abgelegt (Schluessel `strava:15m` / `strava:day`, `window_start` = Fensterbeginn). Vor jeder
 * Anfrage prueft `assertStravaBudget()`, ob ein aktuelles Fenster ueber 80 % liegt, und wirft
 * dann `StravaRateLimitError` mit dem Zeitpunkt, ab dem es weitergehen kann.
 */
import "server-only";
import { inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { rateLimits } from "../db/schema";

/** Ab dieser Auslastung (Anteil) werden Jobs verschoben. */
export const STRAVA_BUDGET_THRESHOLD = 0.8;
const KEY_15M = "strava:15m";
const KEY_DAY = "strava:day";
const QUARTER_MS = 15 * 60_000;
const DAY_MS = 24 * 60 * 60_000;
/** Kleiner Puffer nach Fensterwechsel (Uhrenabweichung). */
const SLACK_MS = 30_000;

export class StravaRateLimitError extends Error {
  constructor(
    public readonly retryAt: Date,
    message = "Strava-Rate-Limit fast erreicht",
  ) {
    super(message);
    this.name = "StravaRateLimitError";
  }
}

export interface RateLimitUsage {
  /** Hoechste Auslastung im 15-Minuten-Fenster (0..1+). */
  short: number;
  /** Hoechste Auslastung im Tagesfenster (0..1+). */
  daily: number;
}

function pair(v: string | null): [number, number] | null {
  if (!v) return null;
  const parts = v.split(",").map((x) => Number(x.trim()));
  if (parts.length < 2 || parts.some((n) => !Number.isFinite(n))) return null;
  return [parts[0]!, parts[1]!];
}

/** Liest die Auslastung aus den Antwort-Headern (null, wenn keine Header vorhanden). */
export function parseRateLimitHeaders(headers: Headers): RateLimitUsage | null {
  let short = -1;
  let daily = -1;
  for (const prefix of ["X-RateLimit", "X-ReadRateLimit"]) {
    const limit = pair(headers.get(`${prefix}-Limit`));
    const usage = pair(headers.get(`${prefix}-Usage`));
    if (!limit || !usage) continue;
    if (limit[0] > 0) short = Math.max(short, usage[0] / limit[0]);
    if (limit[1] > 0) daily = Math.max(daily, usage[1] / limit[1]);
  }
  if (short < 0 && daily < 0) return null;
  return { short: Math.max(short, 0), daily: Math.max(daily, 0) };
}

export function quarterStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / QUARTER_MS) * QUARTER_MS);
}

export function dayStart(now: Date): Date {
  return new Date(Math.floor(now.getTime() / DAY_MS) * DAY_MS);
}

/** Wann es weitergehen kann, wenn das kurze bzw. das Tagesfenster ausgeschoepft ist. */
export function retryAtFor(window: "short" | "daily", now: Date): Date {
  return window === "daily"
    ? new Date(dayStart(now).getTime() + DAY_MS + SLACK_MS)
    : new Date(quarterStart(now).getTime() + QUARTER_MS + SLACK_MS);
}

/**
 * Pure Entscheidung: muss gewartet werden? `stored` sind die gespeicherten Auslastungen mit
 * ihrem Fensterbeginn; Werte aus abgelaufenen Fenstern zaehlen nicht.
 */
export function budgetRetryAt(
  stored: { short?: { windowStart: Date; permille: number }; daily?: { windowStart: Date; permille: number } },
  now = new Date(),
  threshold = STRAVA_BUDGET_THRESHOLD,
): Date | null {
  const limit = threshold * 1000;
  if (stored.daily && stored.daily.windowStart.getTime() === dayStart(now).getTime() && stored.daily.permille >= limit) {
    return retryAtFor("daily", now);
  }
  if (stored.short && stored.short.windowStart.getTime() === quarterStart(now).getTime() && stored.short.permille >= limit) {
    return retryAtFor("short", now);
  }
  return null;
}

/** Speichert die Auslastung aus einer Strava-Antwort (Maximum je Fenster). */
export async function recordStravaUsage(usage: RateLimitUsage, now = new Date()): Promise<void> {
  const rows = [
    { key: KEY_15M, windowStart: quarterStart(now), count: Math.round(usage.short * 1000) },
    { key: KEY_DAY, windowStart: dayStart(now), count: Math.round(usage.daily * 1000) },
  ];
  for (const r of rows) {
    await db
      .insert(rateLimits)
      .values(r)
      .onConflictDoUpdate({
        target: rateLimits.key,
        set: {
          count: sql`case when ${rateLimits.windowStart} = ${r.windowStart.toISOString()}::timestamptz
                          then greatest(${rateLimits.count}, ${r.count}) else ${r.count} end`,
          windowStart: r.windowStart,
        },
      });
  }
}

/** Markiert ein Fenster als ausgeschoepft (z. B. nach HTTP 429 ohne Header). */
export async function markStravaExhausted(window: "short" | "daily", now = new Date()): Promise<void> {
  await recordStravaUsage(window === "daily" ? { short: 1, daily: 1 } : { short: 1, daily: 0 }, now);
}

/** Wirft `StravaRateLimitError`, wenn ein aktuelles Fenster ueber dem Schwellwert liegt. */
export async function assertStravaBudget(now = new Date()): Promise<void> {
  const rows = await db.select().from(rateLimits).where(inArray(rateLimits.key, [KEY_15M, KEY_DAY]));
  const by = new Map(rows.map((r) => [r.key, { windowStart: r.windowStart, permille: r.count }]));
  const retryAt = budgetRetryAt({ short: by.get(KEY_15M), daily: by.get(KEY_DAY) }, now);
  if (retryAt) throw new StravaRateLimitError(retryAt);
}
