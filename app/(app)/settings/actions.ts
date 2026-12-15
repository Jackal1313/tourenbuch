"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { revokeLink } from "@/lib/db/repos/share-links";
import { updateUserDisplayName } from "@/lib/db/repos/users";
import { requireUser } from "@/lib/session";

const MAX_DISPLAY_NAME = 60;

const profileSchema = z.object({
  displayName: z
    .string()
    .trim()
    .max(MAX_DISPLAY_NAME, `Der Anzeigename darf höchstens ${MAX_DISPLAY_NAME} Zeichen lang sein.`)
    // Steuerzeichen und Zeilenumbrueche sind in Namen nie sinnvoll
    .refine((v) => !/[\u0000-\u001f\u007f]/.test(v), "Der Anzeigename enthält ungültige Zeichen."),
});

/** Anzeigename aendern; leer = wieder Namen bzw. E-Mail-Anfang verwenden. */
export async function updateProfileAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = profileSchema.safeParse({ displayName: String(formData.get("displayName") ?? "") });
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingabe prüfen.");
  await updateUserDisplayName(user.id, parsed.data.displayName || null);
  revalidatePath("/", "layout");
  return ok("Anzeigename gespeichert.");
}

/** Freigabe-Link widerrufen (nur eigene Links). */
export async function revokeLinkAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("linkId") ?? "");
  await revokeLink(user.id, id);
  revalidatePath("/settings");
}
