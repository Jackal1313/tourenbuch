"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { getShareState, setUserShares, setVisibility, type ShareState, type ShareTarget } from "@/lib/db/repos/shares";
import { requireUser } from "@/lib/session";
import { TOUR_VISIBILITIES } from "@/lib/types";

const targetSchema = z.object({ kind: z.enum(["tour", "list"]), id: z.uuid() });

function revalidateTarget(t: ShareTarget) {
  revalidatePath(t.kind === "tour" ? `/tours/${t.id}` : `/lists/${t.id}`);
  revalidatePath(t.kind === "tour" ? "/tours" : "/lists");
}

/** Zustand fuer den Teilen-Dialog (nur Besitzer). */
export async function getShareStateAction(target: unknown): Promise<{ ok: true; state: ShareState } | { ok: false; message: string }> {
  const user = await requireUser();
  const t = targetSchema.safeParse(target);
  if (!t.success) return { ok: false, message: "Ungültige Anfrage." };
  const state = await getShareState(user.id, t.data);
  if (!state) return { ok: false, message: "Nicht gefunden oder du darfst das nicht teilen." };
  return { ok: true, state };
}

const saveSchema = z.object({
  target: targetSchema,
  visibility: z.enum(TOUR_VISIBILITIES),
  userIds: z.array(z.string().min(1).max(100)).max(200),
});

/** Sichtbarkeit und einzelne Nutzer einer eigenen Tour/Liste speichern (lesender Zugriff). */
export async function saveShareAction(input: unknown): Promise<ActionState> {
  const user = await requireUser();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail("Ungültige Anfrage.");
  const { target, visibility, userIds } = parsed.data;
  const visOk = await setVisibility(user.id, target, visibility);
  const usersOk = visOk && (await setUserShares(user.id, target, userIds));
  if (!visOk || !usersOk) return fail("Nicht gefunden oder du darfst das nicht teilen.");
  revalidateTarget(target);
  return ok("Freigabe gespeichert.");
}
