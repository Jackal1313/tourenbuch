"use server";

import { rawInputError } from "@/lib/de-date-input";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import {
  addChecklistItem,
  applyChecklistTemplate,
  deleteChecklistItem,
  setChecklistItemDone,
} from "@/lib/db/repos/checklist";
import { inviteParticipant, removeParticipant, respondToInvitation, RESPONSE_STATUSES } from "@/lib/db/repos/participants";
import { markTourDone, type ActualValues } from "@/lib/db/repos/tours";
import { isIsoDate, parseDuration, todayBerlin } from "@/lib/dates";
import { runJobsSoon } from "@/lib/run-jobs-soon";
import { requireUser } from "@/lib/session";
import { enqueueWeatherFetch } from "@/lib/weather-service";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

function refresh(tourId: string) {
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
}

// --- Teilnehmer ---------------------------------------------------------------

export async function inviteParticipantAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const inviteeId = text(formData, "userId");
  if (!inviteeId) return fail("Bitte eine Person auswählen.");
  const res = await inviteParticipant(user.id, tourId, inviteeId);
  if (!res.ok) return fail(res.error);
  refresh(tourId);
  return ok("Eingeladen.");
}

export async function removeParticipantAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  await removeParticipant(user.id, tourId, text(formData, "userId"));
  refresh(tourId);
}

export async function respondAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const status = z.enum(RESPONSE_STATUSES).safeParse(text(formData, "status"));
  if (!status.success) return;
  await respondToInvitation(user.id, tourId, status.data);
  refresh(tourId);
}

// --- Packliste ------------------------------------------------------------------

export async function addChecklistItemAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const res = await addChecklistItem(user.id, tourId, text(formData, "text"));
  if (!res.ok) return fail(res.error);
  refresh(tourId);
  return ok("Hinzugefügt.");
}

export async function toggleChecklistItemAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await setChecklistItemDone(user.id, text(formData, "itemId"), text(formData, "done") === "1");
  refresh(text(formData, "tourId"));
}

export async function deleteChecklistItemAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await deleteChecklistItem(user.id, text(formData, "itemId"));
  refresh(text(formData, "tourId"));
}

export async function applyChecklistTemplateAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const res = await applyChecklistTemplate(user.id, tourId);
  if (!res.ok) return fail(res.error);
  refresh(tourId);
  return ok(res.added ? `${res.added} Vorschläge übernommen.` : "Alle Vorschläge stehen schon auf der Liste.");
}

// --- Als gemacht markieren ------------------------------------------------------

const optNum = (min: number, max: number) =>
  z.preprocess(
    (v) => (typeof v === "string" && v.trim() !== "" ? Number(v.trim().replace(",", ".")) : undefined),
    z.number({ error: "Bitte Zahlen eingeben." }).min(min).max(max).optional(),
  );

const doneSchema = z.object({
  date: z.preprocess((v) => (v === "" ? undefined : v), z.string().refine(isIsoDate, "Ungültiges Datum.").optional()),
  distanceKm: optNum(0, 3000),
  ascentM: optNum(0, 30000),
  descentM: optNum(0, 30000),
  duration: z.preprocess(
    (v) => (typeof v === "string" && v.trim() === "" ? undefined : v),
    z.string().refine((v) => parseDuration(v) !== null, "Dauer als h:mm, z. B. 5:30.").optional(),
  ),
  maxAltM: optNum(-500, 9000),
});

/** Geplante Tour als gemacht markieren; leere Felder behalten den Plan-Wert, Plan bleibt als Vergleich gespeichert. */
export async function markDoneAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const tourId = text(formData, "tourId");
  const dateError = rawInputError(formData, "date", "date");
  if (dateError) return fail(dateError);
  const parsed = doneSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen.");
  const v = parsed.data;
  if (v.date && v.date > todayBerlin()) return fail("Das Datum liegt in der Zukunft. Eine Tour kann erst nach dem Tourtag als gemacht markiert werden.");
  const actual: ActualValues = {};
  if (v.date) {
    actual.date = v.date;
    actual.endDate = null; // Plan-Enddatum gilt nicht fuer ein abweichendes tatsaechliches Datum
  }
  if (v.distanceKm != null) actual.distanceM = Math.round(v.distanceKm * 1000);
  if (v.ascentM != null) actual.ascentM = Math.round(v.ascentM);
  if (v.descentM != null) actual.descentM = Math.round(v.descentM);
  if (v.duration) actual.durationS = parseDuration(v.duration);
  if (v.maxAltM != null) actual.maxAltM = Math.round(v.maxAltM);
  const row = await markTourDone(user.id, tourId, actual);
  if (!row) return fail("Die Tour wurde nicht gefunden, ist nicht mehr geplant oder du darfst sie nicht ändern.");
  try {
    await enqueueWeatherFetch(row);
    runJobsSoon();
  } catch (e) {
    console.error("[tours] Wetter-Job nach 'gemacht' nicht angelegt", e);
  }
  refresh(row.id);
  return ok("Als gemacht markiert.");
}
