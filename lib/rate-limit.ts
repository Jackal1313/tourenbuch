/**
 * Einfacher Rate-Limiter in Postgres (portabel, kein Redis noetig).
 * Ein atomarer Upsert pro Aufruf: Fenster abgelaufen -> Zaehler auf 1, sonst +1.
 */
import "server-only";
import { headers } from "next/headers";
import { sql } from "drizzle-orm";
import { pickClientIp } from "./client-ip";
import { db } from "./db";

export type RateLimitRule = { key: string; limit: number; windowSec: number };

/** Zaehlt einen Versuch und liefert true, solange das Limit nicht ueberschritten ist. */
export async function hit({ key, limit, windowSec }: RateLimitRule): Promise<boolean> {
  const rows = await db.execute<{ count: number }>(sql`
    insert into rate_limits (key, window_start, count) values (${key}, now(), 1)
    on conflict (key) do update set
      count = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                   then 1 else rate_limits.count + 1 end,
      window_start = case when rate_limits.window_start < now() - make_interval(secs => ${windowSec})
                   then now() else rate_limits.window_start end
    returning count`);
  return Number(rows[0]?.count ?? 0) <= limit;
}

/** Liest den Zaehler, ohne zu zaehlen: true, solange das Limit im laufenden Fenster noch nicht erreicht ist. */
export async function underLimit({ key, limit, windowSec }: RateLimitRule): Promise<boolean> {
  const rows = await db.execute<{ count: number }>(sql`
    select count from rate_limits
    where key = ${key} and window_start >= now() - make_interval(secs => ${windowSec})`);
  return Number(rows[0]?.count ?? 0) < limit;
}

/** Prueft mehrere Regeln; alle werden gezaehlt, Ergebnis false sobald eine verletzt ist. */
export async function hitAll(rules: RateLimitRule[]): Promise<boolean> {
  const results = await Promise.all(rules.map(hit));
  return results.every(Boolean);
}

/** Client-IP je nach Deployment (siehe `lib/client-ip.ts`, `TRUST_CF_IP`). */
export async function clientIp(): Promise<string> {
  return pickClientIp(await headers());
}

/** Loescht Zaehler, deren Fenster laenger als einen Tag vorbei ist. */
export async function purgeOldRateLimits(): Promise<void> {
  await db.execute(sql`delete from rate_limits where window_start < now() - interval '1 day'`);
}
