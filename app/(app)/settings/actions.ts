"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { linkCompanionName } from "@/lib/db/repos/companions";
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

/** Freitext-Begleitung `name` in allen eigenen Touren/Huettenbesuchen durch einen App-Nutzer ersetzen. */
export async function linkCompanionAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = String(formData.get("name") ?? "").trim();
  const target = String(formData.get("userId") ?? "");
  if (!name || !target) return fail("Bitte Namen und Nutzer wählen.");
  const n = await linkCompanionName(user.id, name, target);
  if (n === null) return fail("Der gewählte Nutzer wurde nicht gefunden.");
  revalidatePath("/tours", "layout");
  revalidatePath("/settings");
  return ok(n === 0 ? "Nichts zu ändern." : `${n} Eintrag${n === 1 ? "" : "e"} umgestellt.`);
}

/** Freigabe-Link widerrufen (nur eigene Links). */
export async function revokeLinkAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const id = String(formData.get("linkId") ?? "");
  await revokeLink(user.id, id);
  revalidatePath("/settings");
}
