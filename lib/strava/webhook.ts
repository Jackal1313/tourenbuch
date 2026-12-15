/**
 * Strava-Webhook (`/api/strava/webhook`):
 *   GET  Subscription-Validierung: hub.mode=subscribe, hub.verify_token == STRAVA_WEBHOOK_VERIFY_TOKEN
 *        -> {"hub.challenge": <challenge>}
 *   POST Ereignis -> nur pruefen, Besitzer zuordnen und Job `strava.webhookEvent` einreihen;
 *        die eigentliche Arbeit (inkl. Gegenpruefung bei Strava) macht der Job.
 */
import "server-only";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "../db";
import { stravaAccounts } from "../db/schema";
import { enqueueJob } from "../jobs/queue";
import { safeEqual } from "./crypto";

/** Liefert die Challenge, wenn die Validierungsanfrage gueltig ist, sonst null. */
export function verifySubscription(params: URLSearchParams, verifyToken: string | undefined = process.env.STRAVA_WEBHOOK_VERIFY_TOKEN): string | null {
  if (!verifyToken) return null;
  const mode = params.get("hub.mode");
  const token = params.get("hub.verify_token");
  const challenge = params.get("hub.challenge");
  if (mode !== "subscribe" || !token || !challenge || challenge.length > 512) return null;
  return safeEqual(token, verifyToken) ? challenge : null;
}

const idSchema = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

export const webhookEventSchema = z.object({
  object_type: z.enum(["activity", "athlete"]),
  object_id: idSchema,
  aspect_type: z.enum(["create", "update", "delete"]),
  owner_id: idSchema,
  subscription_id: z.number().int().optional(),
  event_time: z.number().optional(),
  updates: z.record(z.string(), z.unknown()).optional(),
});

export type StravaWebhookEvent = z.infer<typeof webhookEventSchema>;

export type WebhookOutcome = "queued" | "ignored" | "invalid";

/** Ereignis annehmen: Besitzer auf strava_accounts abbilden, unbekannte ignorieren, Job anlegen. */
export async function acceptWebhookEvent(body: unknown): Promise<WebhookOutcome> {
  const parsed = webhookEventSchema.safeParse(body);
  if (!parsed.success) return "invalid";
  const ev = parsed.data;
  const expectedSub = process.env.STRAVA_WEBHOOK_SUBSCRIPTION_ID;
  if (expectedSub && ev.subscription_id !== undefined && String(ev.subscription_id) !== expectedSub) return "ignored";

  const [acct] = await db
    .select({ userId: stravaAccounts.userId })
    .from(stravaAccounts)
    .where(eq(stravaAccounts.athleteId, ev.owner_id))
    .limit(1);
  if (!acct) return "ignored";

  if (ev.object_type === "athlete") {
    const deauthorized = String(ev.updates?.authorized ?? "") === "false";
    if (!deauthorized) return "ignored";
    await enqueueJob(
      "strava.webhookEvent",
      { userId: acct.userId, objectType: "athlete", objectId: ev.object_id, aspect: ev.aspect_type, deauthorized: true },
      { dedupeKey: `strava.webhook:athlete:${ev.owner_id}` },
    );
    return "queued";
  }
  await enqueueJob(
    "strava.webhookEvent",
    { userId: acct.userId, objectType: "activity", objectId: ev.object_id, aspect: ev.aspect_type },
    { dedupeKey: `strava.webhook:${acct.userId}:${ev.object_id}:${ev.aspect_type}` },
  );
  return "queued";
}
