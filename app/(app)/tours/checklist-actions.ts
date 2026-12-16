"use server";

import { revalidatePath } from "next/cache";
import { fail, ok, type ActionState } from "@/lib/action-state";
import {
  addChecklistItem,
  applyChecklistTemplate,
  deleteChecklistItem,
  setChecklistItemDone,
} from "@/lib/db/repos/checklist";
import { requireUser } from "@/lib/session";

const text = (fd: FormData, key: string) => String(fd.get(key) ?? "");

function refresh(tourId: string) {
  revalidatePath(`/tours/${tourId}`);
  revalidatePath("/tours");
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
