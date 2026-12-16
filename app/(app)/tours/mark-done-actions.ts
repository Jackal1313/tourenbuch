"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { MAX_COMPANION_NAME, MAX_COMPANIONS } from "@/lib/companions";
import { isIsoDate, todayBerlin } from "@/lib/dates";
import { markTourDone } from "@/lib/db/repos/tours";
import { runJobsSoon } from "@/lib/run-jobs-soon";
import { requireUser } from "@/lib/session";
import { enqueueWeatherFetch } from "@/lib/weather-service";

const companionSchema = z.union([
  z.object({ userId: z.string().min(1).max(100) }).strict(),
  z.object({ name: z.string().trim().min(1).max(MAX_COMPANION_NAME) }).strict(),
]);

const markDoneSchema = z.object({
  date: z.string().refine(isIsoDate, "Ungültiges Datum."),
  aborted: z.boolean().default(false),
  /** Fehlt = vorhandene Begleitung behalten. */
  companions: z.array(companionSchema).max(MAX_COMPANIONS).optional(),
});

export type MarkDoneInput = z.input<typeof markDoneSchema>;

/**
 * Idee als gemacht eintragen (nur Besitzer): Datum (Pflicht, nicht in der Zukunft), abgebrochen,
 * Begleitung. Danach wird das Wetter fuer den Tourtag geholt.
 */
export async function markDoneAction(tourId: string, input: MarkDoneInput): Promise<ActionState> {
  const user = await requireUser();
  const parsed = markDoneSchema.safeParse(input);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen.");
  const v = parsed.data;
  if (v.date > todayBerlin()) return fail("Das Datum liegt in der Zukunft.");
  const row = await markTourDone(user.id, tourId, { date: v.date, aborted: v.aborted, companions: v.companions });
  if (!row) return fail("Die Tour wurde nicht gefunden, ist keine Idee mehr oder du darfst sie nicht ändern.");
  try {
    await enqueueWeatherFetch(row);
    runJobsSoon();
  } catch (e) {
    console.error("[tours] Wetter-Job nach 'gemacht' nicht angelegt", e);
  }
  revalidatePath(`/tours/${row.id}`);
  revalidatePath("/tours");
  return ok("Als gemacht eingetragen.");
}
