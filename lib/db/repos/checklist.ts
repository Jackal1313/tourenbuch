/**
 * Packliste einer Tour. Lesen: jeder, der die Tour sehen darf. Aendern: Besitzer und Teilnehmer,
 * die nicht abgesagt haben (`canEditChecklist`).
 */
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { canEditChecklist, tourReadableBy } from "../../authz";
import { missingTemplateItems } from "../../checklist-templates";
import { db } from "../index";
import { tourChecklistItems, tourParticipants, tours } from "../schema";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export type ChecklistItem = typeof tourChecklistItems.$inferSelect;
export type ChecklistResult = { ok: true } | { ok: false; error: string };
const DENIED = { ok: false as const, error: "Keine Berechtigung für die Packliste." };
export const MAX_CHECKLIST_ITEMS = 200;

export async function listChecklist(userId: string, tourId: string): Promise<ChecklistItem[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({ item: tourChecklistItems })
    .from(tourChecklistItems)
    .innerJoin(tours, eq(tours.id, tourChecklistItems.tourId))
    .where(and(eq(tourChecklistItems.tourId, tourId), tourReadableBy(userId)))
    .orderBy(asc(tourChecklistItems.sortOrder), asc(tourChecklistItems.createdAt));
  return rows.map((r) => r.item);
}

/** Darf `userId` die Packliste der Tour bearbeiten? Laedt die noetigen Daten und nutzt `canEditChecklist`. */
export async function canUserEditChecklist(userId: string, tourId: string): Promise<{ allowed: boolean; type: string | null }> {
  if (!isUuid(tourId)) return { allowed: false, type: null };
  const [tour] = await db.select({ ownerId: tours.ownerId, type: tours.type }).from(tours).where(eq(tours.id, tourId)).limit(1);
  if (!tour) return { allowed: false, type: null };
  const participants = await db
    .select({ userId: tourParticipants.userId, status: tourParticipants.status })
    .from(tourParticipants)
    .where(eq(tourParticipants.tourId, tourId));
  return { allowed: canEditChecklist(userId, { ownerId: tour.ownerId, participants }), type: tour.type };
}

type Tx = Pick<typeof db, "select" | "insert" | "execute">;

async function nextSort(tx: Tx, tourId: string): Promise<number> {
  const [r] = await tx
    .select({ max: sql<number | null>`max(${tourChecklistItems.sortOrder})` })
    .from(tourChecklistItems)
    .where(eq(tourChecklistItems.tourId, tourId));
  return (r?.max ?? -1) + 1;
}

/**
 * Packliste der Tour exklusiv bearbeiten: Tour-Zeile sperren, damit Limit-Pruefung und
 * Sortierposition parallel nicht doppelt vergeben werden.
 */
function withChecklistLock<T>(tourId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db.transaction(async (tx) => {
    await tx.select({ id: tours.id }).from(tours).where(eq(tours.id, tourId)).for("no key update");
    return fn(tx);
  });
}

export async function addChecklistItem(userId: string, tourId: string, text: string): Promise<ChecklistResult> {
  const clean = text.trim().slice(0, 200);
  if (!clean) return { ok: false, error: "Bitte einen Text eingeben." };
  const { allowed } = await canUserEditChecklist(userId, tourId);
  if (!allowed) return DENIED;
  return withChecklistLock(tourId, async (tx) => {
    const [{ n } = { n: 0 }] = await tx.select({ n: sql<number>`count(*)::int` }).from(tourChecklistItems).where(eq(tourChecklistItems.tourId, tourId));
    if (n >= MAX_CHECKLIST_ITEMS) return { ok: false, error: "Die Packliste ist voll." } as const;
    await tx.insert(tourChecklistItems).values({ tourId, text: clean, sortOrder: await nextSort(tx, tourId) });
    return { ok: true } as const;
  });
}

/** Vorlage fuer den Tourtyp uebernehmen (nur fehlende Punkte). Liefert die Anzahl neuer Punkte. */
export async function applyChecklistTemplate(userId: string, tourId: string): Promise<{ ok: true; added: number } | { ok: false; error: string }> {
  const { allowed, type } = await canUserEditChecklist(userId, tourId);
  if (!allowed || !type) return DENIED;
  return withChecklistLock(tourId, async (tx) => {
    const existing = await tx.select({ text: tourChecklistItems.text }).from(tourChecklistItems).where(eq(tourChecklistItems.tourId, tourId));
    const missing = missingTemplateItems(type, existing.map((e) => e.text)).slice(0, Math.max(0, MAX_CHECKLIST_ITEMS - existing.length));
    if (!missing.length) return { ok: true, added: 0 } as const;
    const start = await nextSort(tx, tourId);
    await tx.insert(tourChecklistItems).values(missing.map((text, i) => ({ tourId, text, sortOrder: start + i })));
    return { ok: true, added: missing.length } as const;
  });
}

async function itemTour(itemId: string): Promise<string | null> {
  if (!isUuid(itemId)) return null;
  const [r] = await db.select({ tourId: tourChecklistItems.tourId }).from(tourChecklistItems).where(eq(tourChecklistItems.id, itemId)).limit(1);
  return r?.tourId ?? null;
}

export async function setChecklistItemDone(userId: string, itemId: string, done: boolean): Promise<ChecklistResult> {
  const tourId = await itemTour(itemId);
  if (!tourId || !(await canUserEditChecklist(userId, tourId)).allowed) return DENIED;
  await db.update(tourChecklistItems).set({ done }).where(eq(tourChecklistItems.id, itemId));
  return { ok: true };
}

export async function deleteChecklistItem(userId: string, itemId: string): Promise<ChecklistResult> {
  const tourId = await itemTour(itemId);
  if (!tourId || !(await canUserEditChecklist(userId, tourId)).allowed) return DENIED;
  await db.delete(tourChecklistItems).where(eq(tourChecklistItems.id, itemId));
  return { ok: true };
}
