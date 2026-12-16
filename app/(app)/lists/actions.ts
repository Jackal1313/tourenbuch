"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import {
  addTourToList,
  createList,
  deleteList,
  getListTourIds,
  MAX_LIST_DESCRIPTION,
  MAX_LIST_NAME,
  removeTourFromList,
  reorderList,
  updateList,
  type ListItemResult,
} from "@/lib/db/repos/lists";
import { searchOwnTours } from "@/lib/db/repos/tours";
import { requireUser } from "@/lib/session";

const idSchema = z.uuid();

const listFieldsSchema = z.object({
  name: z.string().trim().min(1, "Bitte einen Namen eingeben.").max(MAX_LIST_NAME, `Höchstens ${MAX_LIST_NAME} Zeichen.`),
  description: z.string().trim().max(MAX_LIST_DESCRIPTION, `Höchstens ${MAX_LIST_DESCRIPTION} Zeichen.`).optional(),
});

function parseFields(formData: FormData) {
  return listFieldsSchema.safeParse({
    name: String(formData.get("name") ?? ""),
    description: String(formData.get("description") ?? ""),
  });
}

function revalidateList(listId: string) {
  revalidatePath("/lists");
  revalidatePath(`/lists/${listId}`);
}

function itemError(res: Extract<ListItemResult, { ok: false }>): string {
  if (res.error === "not_own_tour") return "Du kannst nur eigene Touren in eine Liste aufnehmen.";
  if (res.error === "too_many") return "Die Liste ist voll.";
  return "Die Liste wurde nicht gefunden oder du darfst sie nicht ändern.";
}

/** Neue Liste anlegen (Name, Beschreibung); danach Weiterleitung auf die Liste. */
export async function createListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const parsed = parseFields(formData);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen.");
  const row = await createList(user.id, { name: parsed.data.name, description: parsed.data.description ?? null });
  if (!row) return fail("Die Liste konnte nicht angelegt werden.");
  revalidatePath("/lists");
  redirect(`/lists/${row.id}`);
}

/** Name und Beschreibung einer eigenen Liste ändern. */
export async function updateListAction(_prev: ActionState, formData: FormData): Promise<ActionState> {
  const user = await requireUser();
  const listId = String(formData.get("id") ?? "");
  if (!idSchema.safeParse(listId).success) return fail("Ungültige Anfrage.");
  const parsed = parseFields(formData);
  if (!parsed.success) return fail(parsed.error.issues[0]?.message ?? "Bitte die Eingaben prüfen.");
  const row = await updateList(user.id, listId, { name: parsed.data.name, description: parsed.data.description ?? null });
  if (!row) return fail("Die Liste wurde nicht gefunden oder du darfst sie nicht ändern.");
  revalidateList(listId);
  return ok("Liste gespeichert.");
}

/** Eigene Liste löschen (die Touren bleiben erhalten). */
export async function deleteListAction(formData: FormData): Promise<void> {
  const user = await requireUser();
  const listId = String(formData.get("id") ?? "");
  if (idSchema.safeParse(listId).success) await deleteList(user.id, listId);
  revalidatePath("/lists");
  redirect("/lists");
}

/** Eigene Tour ans Ende einer eigenen Liste setzen. */
export async function addTourToListAction(listId: string, tourId: string): Promise<ActionState> {
  const user = await requireUser();
  const res = await addTourToList(user.id, String(listId), String(tourId));
  if (!res.ok) return fail(itemError(res));
  revalidateList(listId);
  revalidatePath(`/tours/${tourId}`);
  return ok("Zur Liste hinzugefügt.");
}

/** Tour aus einer eigenen Liste entfernen. */
export async function removeTourFromListAction(listId: string, tourId: string): Promise<ActionState> {
  const user = await requireUser();
  const removed = await removeTourFromList(user.id, String(listId), String(tourId));
  if (!removed) return fail("Die Tour steht nicht (mehr) in dieser Liste.");
  revalidateList(listId);
  revalidatePath(`/tours/${tourId}`);
  return ok("Aus der Liste entfernt.");
}

/** Tour in einer eigenen Liste eine Position nach oben/unten schieben. */
export async function moveListTourAction(listId: string, tourId: string, direction: "up" | "down"): Promise<ActionState> {
  const user = await requireUser();
  const ids = await getListTourIds(user.id, String(listId));
  if (!ids) return fail("Die Liste wurde nicht gefunden.");
  const i = ids.indexOf(String(tourId));
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return ok("Reihenfolge unverändert.");
  [ids[i], ids[j]] = [ids[j]!, ids[i]!];
  if (!(await reorderList(user.id, String(listId), ids))) return fail("Die Liste wurde nicht gefunden oder du darfst sie nicht ändern.");
  revalidateList(listId);
  return ok("Reihenfolge geändert.");
}

/** Haken in "Zu Liste hinzufügen" (Tourdetail): Tour in eine eigene Liste aufnehmen bzw. daraus entfernen. */
export async function setTourInListAction(tourId: string, listId: string, include: boolean): Promise<ActionState> {
  return include ? addTourToListAction(listId, tourId) : removeTourFromListAction(listId, tourId);
}

/** Neue Liste anlegen und die Tour direkt hineinlegen ("Zu Liste hinzufügen", Tourdetail). */
export async function createListForTourAction(
  tourId: string,
  name: string,
): Promise<{ status: "error"; message: string } | { status: "ok"; message: string; listId: string }> {
  const user = await requireUser();
  const parsed = listFieldsSchema.safeParse({ name, description: "" });
  if (!parsed.success) return { status: "error", message: parsed.error.issues[0]?.message ?? "Bitte einen Namen eingeben." };
  const row = await createList(user.id, { name: parsed.data.name });
  if (!row) return { status: "error", message: "Die Liste konnte nicht angelegt werden." };
  const res = await addTourToList(user.id, row.id, String(tourId));
  revalidateList(row.id);
  revalidatePath(`/tours/${tourId}`);
  if (!res.ok) return { status: "error", message: itemError(res) };
  return { status: "ok", message: "Liste angelegt und Tour hinzugefügt.", listId: row.id };
}

export interface OwnTourHit {
  id: string;
  title: string;
  date: string | null;
  status: "idea" | "done";
  inList: boolean;
}

/** Suche in eigenen Touren (Ideen und gemachte) zum Hinzufügen zu einer eigenen Liste. */
export async function searchOwnToursAction(listId: string, query: string): Promise<OwnTourHit[]> {
  const user = await requireUser();
  const ids = await getListTourIds(user.id, String(listId));
  if (!ids) return [];
  const inList = new Set(ids);
  const hits = await searchOwnTours(user.id, String(query ?? ""), 15);
  return hits.map((h) => ({ ...h, inList: inList.has(h.id) }));
}
