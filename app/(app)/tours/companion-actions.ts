"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { parseCompanionInput, type CompanionOptions } from "@/lib/companions";
import { removeSelfAsCompanion, setTourCompanions, suggestCompanionNames } from "@/lib/db/repos/companions";
import { listShareCandidates } from "@/lib/db/repos/shares";
import { requireUser } from "@/lib/session";

/** Auswahl fuer den Begleitungs-Editor: andere App-Nutzer (ohne E-Mail) und frueher genutzte Namen. */
export async function getCompanionOptionsAction(): Promise<CompanionOptions> {
  const user = await requireUser();
  const [candidates, suggestions] = await Promise.all([listShareCandidates(user.id), suggestCompanionNames(user.id, "", 100)]);
  return { candidates, suggestions };
}

/** Begleitung einer eigenen Tour ersetzen (nur Besitzer). */
export async function setTourCompanionsAction(tourId: string, companions: unknown): Promise<ActionState> {
  const user = await requireUser();
  const input = parseCompanionInput(companions, user.id);
  const saved = await setTourCompanions(user.id, String(tourId), input);
  if (!saved) return fail("Die Tour wurde nicht gefunden oder du darfst sie nicht ändern.");
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
  return ok("Begleitung gespeichert.");
}

/** Sich selbst als Begleitung einer fremden Tour austragen. */
export async function removeSelfAsCompanionAction(tourId: string): Promise<ActionState> {
  const user = await requireUser();
  const removed = await removeSelfAsCompanion(user.id, String(tourId));
  if (!removed) return fail("Du bist bei dieser Tour nicht als Begleitung eingetragen.");
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
  return ok("Du wurdest als Begleitung ausgetragen.");
}
