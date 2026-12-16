/**
 * Parser-Ueberwachung: je URL-Import ein Ereignis (Seite, Erfolg, Fehlercode), ohne URL-Inhalt
 * und ohne Personenbezug. Auswertung fuer den Admin-Status in den Einstellungen.
 */
import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { db } from "../index";
import { importEvents } from "../schema";

const MAX_SITE = 60;
const MAX_CODE = 80;

/** Ereignis schreiben. Fehler hier duerfen einen Import nie scheitern lassen (Aufrufer: catch). */
export async function recordImportEvent(site: string, ok: boolean, errorCode: string | null = null): Promise<void> {
  await db.insert(importEvents).values({
    site: site.slice(0, MAX_SITE) || "unknown",
    ok,
    errorCode: ok ? null : (errorCode?.slice(0, MAX_CODE) ?? "unknown"),
  });
}

export interface ImportSiteStats {
  site: string;
  total: number;
  ok: number;
  failed: number;
  /** Erfolgsquote 0..1 (null ohne Ereignisse). */
  successRate: number | null;
  lastAt: Date | null;
  lastError: { code: string; at: Date } | null;
}

/** Statistik der letzten `days` Tage je Seite (oder nur fuer `site`), alphabetisch. */
export async function getImportStats(opts: { site?: string; days?: number; now?: Date } = {}): Promise<ImportSiteStats[]> {
  const days = Math.max(1, Math.min(opts.days ?? 30, 365));
  const since = new Date((opts.now ?? new Date()).getTime() - days * 86_400_000);
  const where = and(gte(importEvents.at, since), opts.site ? eq(importEvents.site, opts.site) : undefined);
  const [agg, errors] = await Promise.all([
    db
      .select({
        site: importEvents.site,
        total: sql<number>`count(*)::int`,
        ok: sql<number>`count(*) filter (where ${importEvents.ok})::int`,
        lastAt: sql<Date | null>`max(${importEvents.at})`.mapWith((v: string | Date | null) => (v ? new Date(v) : null)),
      })
      .from(importEvents)
      .where(where)
      .groupBy(importEvents.site)
      .orderBy(importEvents.site),
    db
      .selectDistinctOn([importEvents.site], { site: importEvents.site, code: importEvents.errorCode, at: importEvents.at })
      .from(importEvents)
      .where(and(where, eq(importEvents.ok, false)))
      .orderBy(importEvents.site, desc(importEvents.at)),
  ]);
  const lastError = new Map(errors.map((e) => [e.site, { code: e.code ?? "unknown", at: e.at }]));
  return agg.map((a) => ({
    site: a.site,
    total: a.total,
    ok: a.ok,
    failed: a.total - a.ok,
    successRate: a.total ? a.ok / a.total : null,
    lastAt: a.lastAt,
    lastError: lastError.get(a.site) ?? null,
  }));
}
