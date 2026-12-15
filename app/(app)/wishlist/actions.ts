"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { addWish, convertWishToTour, deleteWish } from "@/lib/db/repos/wishlist";
import { requireUser } from "@/lib/session";
import { TOUR_TYPES } from "@/lib/types";

const blank = (v: unknown) => (typeof v === "string" && v.trim() === "" ? undefined : v);
const opt = (max: number) => z.preprocess(blank, z.string().trim().max(max).optional());

const wishSchema = z.object({
  title: z.string().trim().min(1, "Bitte einen Titel eingeben.").max(200),
  peakName: opt(200),
  peakOsmId: z.preprocess((v) => (blank(v) === undefined ? undefined : Number(v)), z.number().int().positive().optional()),
  routeText: opt(200),
  type: z.preprocess(blank, z.enum(TOUR_TYPES).optional()),
  sourceUrl: z.preprocess(blank, z.url({ protocol: /^https?$/, error: "Bitte einen gültigen Link (http/https) angeben." }).max(2000).optional()),
  notes: opt(5000),
  priority: z.preprocess((v) => (blank(v) === undefined ? undefined : Number(v)), z.number().int().min(1).max(3).optional()),
});

export async function addWishAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = wishSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen.");
  await addWish(user.id, parsed.data);
  revalidatePath("/wishlist");
  return ok("Zur Wunschliste hinzugefügt.");
}

export async function deleteWishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await deleteWish(user.id, String(formData.get("id") ?? ""));
  revalidatePath("/wishlist");
}

/** Wunsch in geplante Tour umwandeln und direkt zum Bearbeiten (Datum etc.) springen. */
export async function convertWishAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const tourId = await convertWishToTour(user.id, String(formData.get("id") ?? ""));
  revalidatePath("/wishlist");
  revalidatePath("/tours");
  redirect(tourId ? `/tours/${tourId}/edit` : "/wishlist");
}
