"use server";

import { revalidatePath } from "next/cache";
import { revokeInvite } from "@/lib/db/repos/invites";
import { inviteUser } from "@/lib/invites";
import { requireAdmin } from "@/lib/session";

export type InviteFormState = { status: "idle" } | { status: "ok"; message: string } | { status: "error"; message: string };

export async function createInviteAction(_prev: InviteFormState, formData: FormData): Promise<InviteFormState> {
  const admin = await requireAdmin();
  const email = String(formData.get("email") ?? "");
  try {
    const res = await inviteUser(email, admin.id);
    if (!res.ok) return { status: "error", message: res.error };
    revalidatePath("/admin/invites");
    return { status: "ok", message: `Einladung an ${res.email} verschickt.` };
  } catch (err) {
    console.error("[invites] Versand fehlgeschlagen", err);
    return { status: "error", message: "Die Einladung konnte nicht verschickt werden (E-Mail-Versand fehlgeschlagen)." };
  }
}

export async function revokeInviteAction(formData: FormData): Promise<void> {
  await requireAdmin();
  const id = String(formData.get("id") ?? "");
  if (id) await revokeInvite(id);
  revalidatePath("/admin/invites");
}
