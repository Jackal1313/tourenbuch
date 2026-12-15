"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { addMemberByEmail, createGroup, deleteGroup, leaveGroup, removeMember, renameGroup } from "@/lib/db/repos/groups";
import { requireUser } from "@/lib/session";

const nameSchema = z.string().trim().min(1, "Bitte einen Namen eingeben.").max(80, "Der Name ist zu lang (höchstens 80 Zeichen).");
const descSchema = z.string().trim().max(300, "Die Beschreibung ist zu lang (höchstens 300 Zeichen).");

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

export async function createGroupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = nameSchema.safeParse(text(formData, "name"));
  if (!name.success) return fail(name.error.issues[0]!.message);
  const desc = descSchema.safeParse(text(formData, "description"));
  if (!desc.success) return fail(desc.error.issues[0]!.message);
  await createGroup(user.id, name.data, desc.data);
  revalidatePath("/groups");
  return ok(`Gruppe „${name.data}“ angelegt.`);
}

export async function renameGroupAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const name = nameSchema.safeParse(text(formData, "name"));
  if (!name.success) return fail(name.error.issues[0]!.message);
  const desc = descSchema.safeParse(text(formData, "description"));
  if (!desc.success) return fail(desc.error.issues[0]!.message);
  const res = await renameGroup(user.id, text(formData, "groupId"), name.data, desc.data);
  if (!res.ok) return fail(res.error);
  revalidatePath("/groups");
  return ok("Gespeichert.");
}

export async function addMemberAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const email = z.string().trim().max(254).pipe(z.email("Bitte eine gültige E-Mail-Adresse eingeben.")).safeParse(text(formData, "email"));
  if (!email.success) return fail(email.error.issues[0]!.message);
  const res = await addMemberByEmail(user.id, text(formData, "groupId"), email.data);
  if (!res.ok) return fail(res.error);
  revalidatePath("/groups");
  return ok("Mitglied hinzugefügt.");
}

export async function removeMemberAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await removeMember(user.id, text(formData, "groupId"), text(formData, "userId"));
  revalidatePath("/groups");
  revalidatePath("/tours");
}

export async function leaveGroupAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await leaveGroup(user.id, text(formData, "groupId"));
  revalidatePath("/groups");
  revalidatePath("/tours");
}

export async function deleteGroupAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  await deleteGroup(user.id, text(formData, "groupId"));
  revalidatePath("/groups");
  revalidatePath("/tours");
}
