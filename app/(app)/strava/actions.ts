"use server";

/**
 * Server Actions fuer Strava-Eingang und -Einstellungen. Jede Action holt den Nutzer aus der
 * Session; die Repository-Funktionen schraenken auf eigene Eingangszeilen ein (fremde IDs
 * werden still ignoriert).
 */
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  acceptInboxItems,
  clearRemoteFlags,
  ignoreInboxItems,
  MAX_SELECTION,
  resetBackfill,
  restoreInboxItems,
} from "@/lib/db/repos/strava";
import { enqueueJob } from "@/lib/jobs";
import { runJobsSoon } from "@/lib/run-jobs-soon";
import { requireUser } from "@/lib/session";
import { parseImportOptions } from "@/lib/strava/import";
import { disconnectStrava, getStravaAccount } from "@/lib/strava/oauth";

export type InboxActionResult = { ok: boolean; message: string };

const idsSchema = z.array(z.string()).max(MAX_SELECTION);

function revalidate() {
  revalidatePath("/strava/inbox");
  revalidatePath("/settings/strava");
  revalidatePath("/", "layout");
}

/** Auswahl ins Tourenbuch uebernehmen: Zeilen -> accepted, je Aktivitaet ein Import-Job. */
export async function importInboxAction(ids: string[], opts: { tourType?: string; visibility?: string }): Promise<InboxActionResult> {
  const user = await requireUser();
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Ungültige Auswahl." };
  const options = parseImportOptions(opts ?? {});
  const activityIds = await acceptInboxItems(user.id, parsed.data);
  for (const activityId of activityIds) {
    await enqueueJob(
      "strava.fetchStreams",
      { userId: user.id, activityId, tourType: options.tourType, visibility: options.visibility },
      { dedupeKey: `strava.fetchStreams:${user.id}:${activityId}` },
    );
  }
  if (activityIds.length) runJobsSoon();
  revalidate();
  return {
    ok: activityIds.length > 0,
    message: activityIds.length
      ? `${activityIds.length} ${activityIds.length === 1 ? "Aktivität wird" : "Aktivitäten werden"} übernommen.`
      : "Keine passenden Einträge ausgewählt.",
  };
}

export async function ignoreInboxAction(ids: string[]): Promise<InboxActionResult> {
  const user = await requireUser();
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Ungültige Auswahl." };
  const n = await ignoreInboxItems(user.id, parsed.data);
  revalidate();
  return { ok: n > 0, message: n ? `${n} ignoriert.` : "Keine offenen Einträge ausgewählt." };
}

export async function restoreInboxAction(ids: string[]): Promise<InboxActionResult> {
  const user = await requireUser();
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Ungültige Auswahl." };
  const n = await restoreInboxItems(user.id, parsed.data);
  revalidate();
  return { ok: n > 0, message: n ? `${n} zurückgeholt.` : "Keine ignorierten Einträge ausgewählt." };
}

export async function clearRemoteFlagsAction(ids: string[]): Promise<InboxActionResult> {
  const user = await requireUser();
  const parsed = idsSchema.safeParse(ids);
  if (!parsed.success) return { ok: false, message: "Ungültige Auswahl." };
  const n = await clearRemoteFlags(user.id, parsed.data);
  revalidate();
  return { ok: n > 0, message: n ? "Hinweis entfernt." : "Nichts geändert." };
}

/** Erstbefuellung (erneut) starten. */
export async function restartBackfillAction(): Promise<void> {
  const user = await requireUser();
  if (await resetBackfill(user.id)) {
    await enqueueJob("strava.backfill", { userId: user.id }, { dedupeKey: `strava.backfill:${user.id}` });
    runJobsSoon();
  }
  revalidate();
}

/** Verarbeitung anstossen (z. B. nach Rate-Limit-Pause), ohne etwas zu aendern. */
export async function resumeBackfillAction(): Promise<void> {
  const user = await requireUser();
  const acct = await getStravaAccount(user.id);
  if (acct && !acct.backfillDone && !acct.reauthRequired) {
    await enqueueJob("strava.backfill", { userId: user.id }, { dedupeKey: `strava.backfill:${user.id}` });
    runJobsSoon();
  }
  revalidate();
}

/** Trennen: Zugriff bei Strava widerrufen und Tokens loeschen. */
export async function disconnectStravaAction(): Promise<void> {
  const user = await requireUser();
  await disconnectStrava(user.id);
  revalidate();
}
