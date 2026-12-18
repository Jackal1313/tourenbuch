import "server-only";
import { and, asc, gt, isNull, sql } from "drizzle-orm";
import { db } from "../../db";
import { refreshTrackHuts } from "../../db/repos/tour-huts";
import { tours } from "../../db/schema";
import { enqueueJob } from "../queue";
import { registerJobHandler } from "../registry";

declare module "../types" {
  interface JobPayloads {
    /**
     * Huetten am Track fuer Touren nachberechnen (seitenweise, Keyset nach id). Ohne `all` nur Touren mit
     * `track_huts_at` null. `afterId`/`totals` setzt der Job selbst fuer die Folgeseite.
     */
    "track-huts-backfill": { all?: boolean; afterId?: string; totals?: { processed: number; withHuts: number; failed: number } };
  }
}

/** Touren pro Lauf (S3-Zugriff je Tour; Vercel-Funktion hat ein Zeitlimit). */
export const TRACK_HUTS_BACKFILL_PAGE_SIZE = 10;
/** Nach dieser Zeit wird die Seite vorzeitig beendet (Rest kommt im Folgejob). */
const PAGE_TIME_BUDGET_MS = 20_000;

export interface TrackHutsBackfillResult {
  processed: number;
  withHuts: number;
  failed: number;
  /** Letzte verarbeitete Tour-ID (Keyset) oder null, wenn nichts mehr offen war. */
  lastId: string | null;
  /** true, wenn es weitere Touren geben kann (Folgejob noetig). */
  more: boolean;
}

/** Eine Seite verarbeiten: Fehler einzelner Touren werden gezaehlt und geloggt, nicht geworfen. */
export async function processTrackHutsBackfillPage(opts: { all?: boolean; afterId?: string; limit?: number; budgetMs?: number }): Promise<TrackHutsBackfillResult> {
  const limit = opts.limit ?? TRACK_HUTS_BACKFILL_PAGE_SIZE;
  const started = Date.now();
  const budget = opts.budgetMs ?? PAGE_TIME_BUDGET_MS;
  const conds = [opts.afterId ? gt(tours.id, opts.afterId) : sql`true`, opts.all ? sql`true` : isNull(tours.trackHutsAt)];
  const rows = await db
    .select({ id: tours.id, ownerId: tours.ownerId, track: tours.track })
    .from(tours)
    .where(and(...conds))
    .orderBy(asc(tours.id))
    .limit(limit);
  const res: TrackHutsBackfillResult = { processed: 0, withHuts: 0, failed: 0, lastId: null, more: rows.length === limit };
  for (const t of rows) {
    if (res.processed > 0 && Date.now() - started > budget) {
      res.more = true;
      break;
    }
    res.processed++;
    res.lastId = t.id;
    try {
      const n = await refreshTrackHuts(t.ownerId, t.id, t.track, undefined, { strict: true });
      if (n > 0) res.withHuts++;
    } catch (err) {
      res.failed++;
      console.error(`[track-huts-backfill] Tour ${t.id} fehlgeschlagen:`, err instanceof Error ? err.message : err);
    }
  }
  return res;
}

registerJobHandler("track-huts-backfill", async (payload) => {
  const res = await processTrackHutsBackfillPage(payload);
  const prev = payload.totals ?? { processed: 0, withHuts: 0, failed: 0 };
  const totals = { processed: prev.processed + res.processed, withHuts: prev.withHuts + res.withHuts, failed: prev.failed + res.failed };
  if (res.more && res.lastId) {
    await enqueueJob("track-huts-backfill", { all: payload.all, afterId: res.lastId, totals }, { dedupeKey: `track-huts-backfill:${res.lastId}`, maxAttempts: 3 });
    console.log(`[track-huts-backfill] Seite fertig (${res.processed} Touren, ${res.failed} Fehler), bisher ${totals.processed}, weiter nach ${res.lastId}`);
  } else {
    console.log(`[track-huts-backfill] Fertig: ${totals.processed} Touren, ${totals.withHuts} mit Huetten am Track, ${totals.failed} Fehler.`);
  }
});
