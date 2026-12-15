/**
 * Strava-Jobs:
 *   strava.backfill       Erstbefuellung: /athlete/activities seitenweise -> nur Eingang (pending)
 *   strava.fetchStreams   bestaetigte Aktivitaet -> Tour (Streams, Track, Gipfel, Wetter-Job)
 *   strava.webhookEvent   Webhook-Ereignis verarbeiten (vorher bei Strava gegenpruefen)
 *
 * Rate-Limit nahe/erreicht -> JobDeferError (ohne Fehlversuch). Token-Refresh gescheitert ->
 * Verbindung "neu verbinden noetig", Job endet ohne Wiederholung (nach dem Neuverbinden
 * werden Erstbefuellung und offene Importe neu eingeplant).
 */
import "server-only";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { addInboxSummaries, applyRemoteDelete, markInboxImportFailed, upsertInboxFromWebhook } from "../../db/repos/strava";
import { stravaAccounts } from "../../db/schema";
import { inboxSummaryFromActivity } from "../../strava/activities";
import { BACKFILL_PAGE_SIZE } from "../../strava/constants";
import { stravaGet, StravaAuthError, StravaNotFoundError, type StravaSummaryActivity } from "../../strava/api";
import { importAcceptedActivity, parseImportOptions } from "../../strava/import";
import { deleteStravaAccount, getStravaAccount, getValidAccessToken, type StravaAccountRow } from "../../strava/oauth";
import { StravaRateLimitError } from "../../strava/rate-limit";
import { registerJobHandler } from "../registry";
import { JobDeferError, type JobContext } from "../types";

declare module "../types" {
  interface JobPayloads {
    "strava.backfill": { userId: string };
    "strava.fetchStreams": { userId: string; activityId: number; tourType?: string; visibility?: string };
    "strava.webhookEvent": {
      userId: string;
      objectType: "activity" | "athlete";
      objectId: number;
      aspect: "create" | "update" | "delete";
      /** Bei Athleten-Update: `updates.authorized === "false"` (Zugriff widerrufen). */
      deauthorized?: boolean;
    };
  }
}

export const BACKFILL_PER_PAGE = BACKFILL_PAGE_SIZE;
/** Zeitbudget je Backfill-Lauf; danach wird der Job sofort wieder eingeplant. */
export const BACKFILL_BUDGET_MS = 20_000;

/** Gemeinsame Fehlerbehandlung: Rate-Limit -> verschieben, Auth -> beenden (Verbindung markiert). */
async function withStrava<T>(userId: string, fn: (acct: StravaAccountRow, token: string) => Promise<T>): Promise<T | undefined> {
  const acct = await getStravaAccount(userId);
  if (!acct || acct.reauthRequired) return undefined;
  try {
    const token = await getValidAccessToken(acct);
    return await fn(acct, token);
  } catch (e) {
    if (e instanceof StravaRateLimitError) throw new JobDeferError(e.retryAt, "Strava-Rate-Limit: verschoben");
    if (e instanceof StravaAuthError) {
      // getValidAccessToken hat bereits markiert; 401 bei API-Aufruf ebenfalls markieren
      await db.update(stravaAccounts).set({ reauthRequired: true }).where(eq(stravaAccounts.userId, userId));
      return undefined;
    }
    throw e;
  }
}

export async function runBackfill(userId: string, budgetMs = BACKFILL_BUDGET_MS): Promise<"done" | "continue" | "skipped"> {
  const started = Date.now();
  const result = await withStrava(userId, async (acct, token) => {
    if (acct.backfillDone) return "done" as const;
    let page = acct.backfillPage;
    for (;;) {
      const list = await stravaGet<StravaSummaryActivity[]>(token, "/athlete/activities", { page, per_page: BACKFILL_PER_PAGE });
      const items = (Array.isArray(list) ? list : []).map(inboxSummaryFromActivity).filter((x) => x !== null);
      await addInboxSummaries(userId, items);
      const done = !Array.isArray(list) || list.length < BACKFILL_PER_PAGE;
      page += 1;
      await db.update(stravaAccounts).set({ backfillPage: page, backfillDone: done }).where(eq(stravaAccounts.userId, userId));
      if (done) return "done" as const;
      if (Date.now() - started > budgetMs) return "continue" as const;
    }
  });
  return result ?? "skipped";
}

registerJobHandler("strava.backfill", async ({ userId }) => {
  const r = await runBackfill(userId);
  // Weitere Seiten: gleicher Job laeuft gleich wieder (Fortschritt steht in backfill_page)
  if (r === "continue") throw new JobDeferError(new Date(Date.now() + 1000), "Erstbefuellung: naechste Seiten");
});

export async function runFetchStreams(
  payload: { userId: string; activityId: number; tourType?: string; visibility?: string },
  ctx: Pick<JobContext, "attempt" | "maxAttempts">,
): Promise<void> {
  const { userId, activityId } = payload;
  try {
    await withStrava(userId, (_acct, token) => importAcceptedActivity(userId, activityId, token, parseImportOptions(payload)));
  } catch (e) {
    if (!(e instanceof JobDeferError) && ctx.attempt >= ctx.maxAttempts) {
      await markInboxImportFailed(userId, activityId, "Import fehlgeschlagen – bitte erneut versuchen.");
    }
    throw e;
  }
}

registerJobHandler("strava.fetchStreams", (payload, ctx) => runFetchStreams(payload, ctx));

export async function runWebhookEvent(p: {
  userId: string;
  objectType: "activity" | "athlete";
  objectId: number;
  aspect: "create" | "update" | "delete";
  deauthorized?: boolean;
}): Promise<void> {
  if (p.objectType === "athlete") {
    if (!p.deauthorized) return;
    // Gegenpruefen: nur wenn der Token wirklich nicht mehr gilt, Verbindung loeschen
    const acct = await getStravaAccount(p.userId);
    if (!acct) return;
    try {
      const token = await getValidAccessToken(acct);
      await stravaGet(token, "/athlete");
      return; // Token gilt noch -> Ereignis nicht echt
    } catch (e) {
      if (e instanceof StravaRateLimitError) throw new JobDeferError(e.retryAt, "Strava-Rate-Limit: verschoben");
      if (!(e instanceof StravaAuthError)) throw e;
    }
    await deleteStravaAccount(p.userId);
    return;
  }

  await withStrava(p.userId, async (acct, token) => {
    // Jedes Ereignis bei Strava gegenpruefen (Webhook-POSTs sind nicht signiert)
    let activity: StravaSummaryActivity | null = null;
    try {
      activity = await stravaGet<StravaSummaryActivity>(token, `/activities/${p.objectId}`);
    } catch (e) {
      if (!(e instanceof StravaNotFoundError)) throw e;
    }
    if (!activity) {
      if (p.aspect === "delete") await applyRemoteDelete(p.userId, p.objectId);
      return;
    }
    // Nur Aktivitaeten des verbundenen Athleten (sonst z. B. fremde oeffentliche Aktivitaet per gefaelschtem Ereignis)
    if (activity.athlete?.id !== acct.athleteId) return;
    const summary = inboxSummaryFromActivity(activity);
    if (!summary || summary.activityId !== p.objectId) return;
    await upsertInboxFromWebhook(p.userId, summary, p.aspect === "create" ? "create" : "update");
  });
}

registerJobHandler("strava.webhookEvent", (payload) => runWebhookEvent(payload));
