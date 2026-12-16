/**
 * Freigaben an einzelne App-Nutzer (`tour_user_shares`, `list_user_shares`) und Sichtbarkeit.
 * Nur der Besitzer der Tour bzw. Liste darf Freigaben sehen und aendern (`canManageShares`).
 * Namen anderer Nutzer werden ohne E-Mail ausgegeben (`publicUserNameSql`).
 */
import "server-only";
import { and, asc, eq, inArray, ne } from "drizzle-orm";
import { listOwnedBy, tourOwnedBy } from "../../authz";
import type { TourVisibility } from "../../types";
import { db } from "../index";
import { listUserShares, tourLists, tours, tourUserShares, users } from "../schema";
import { publicUserNameSql } from "./users";

type Tx = Pick<typeof db, "select" | "insert" | "delete">;
type TxFull = Pick<typeof db, "select" | "insert" | "delete" | "update">;

/** Laenge einer Nutzer-ID, ab der sie sicher ungueltig ist. */
export const MAX_USER_ID_LENGTH = 100;

export const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** Ziel einer Freigabe. */
export type ShareTarget = { kind: "tour"; id: string } | { kind: "list"; id: string };

export interface PublicUser {
  id: string;
  /** Anzeigename ohne E-Mail. */
  name: string;
}

/** Alle anderen App-Nutzer (fuer Teilen und Begleitung), Anzeigename ohne E-Mail, alphabetisch. */
export async function listShareCandidates(userId: string): Promise<PublicUser[]> {
  const rows = await db
    .select({ id: users.id, name: publicUserNameSql })
    .from(users)
    .where(ne(users.id, userId))
    .orderBy(asc(publicUserNameSql));
  return rows;
}

/** Gewuenschte Nutzer-IDs auf existierende andere Nutzer reduzieren (ohne Besitzer, ohne Duplikate). */
export async function filterExistingUserIds(tx: Pick<typeof db, "select">, ownerId: string, userIds: readonly string[]): Promise<string[]> {
  const wanted = [...new Set(userIds.filter((u) => typeof u === "string" && u.length > 0 && u.length <= MAX_USER_ID_LENGTH && u !== ownerId))].slice(0, 200);
  if (!wanted.length) return [];
  const rows = await tx.select({ id: users.id }).from(users).where(inArray(users.id, wanted));
  const known = new Set(rows.map((r) => r.id));
  return wanted.filter((u) => known.has(u));
}

async function ownsTarget(tx: Pick<typeof db, "select">, ownerId: string, target: ShareTarget): Promise<boolean> {
  if (!isUuid(target.id)) return false;
  if (target.kind === "tour") {
    const [t] = await tx.select({ id: tours.id }).from(tours).where(and(eq(tours.id, target.id), tourOwnedBy(ownerId))).limit(1);
    return Boolean(t);
  }
  const [l] = await tx.select({ id: tourLists.id }).from(tourLists).where(and(eq(tourLists.id, target.id), listOwnedBy(ownerId))).limit(1);
  return Boolean(l);
}

/**
 * Freigaben einer eigenen Tour innerhalb einer Transaktion ersetzen (ohne Besitzpruefung, die macht
 * der Aufrufer, z. B. `saveTourWithRelations`).
 */
export async function replaceTourUserSharesTx(tx: Tx, ownerId: string, tourId: string, userIds: readonly string[]): Promise<void> {
  const ids = await filterExistingUserIds(tx, ownerId, userIds);
  await tx.delete(tourUserShares).where(eq(tourUserShares.tourId, tourId));
  if (ids.length) await tx.insert(tourUserShares).values(ids.map((userId) => ({ tourId, userId, createdBy: ownerId })));
}

async function replaceUserSharesTx(tx: TxFull, ownerId: string, target: ShareTarget, userIds: readonly string[]): Promise<void> {
  if (target.kind === "tour") {
    await replaceTourUserSharesTx(tx, ownerId, target.id, userIds);
    return;
  }
  const ids = await filterExistingUserIds(tx, ownerId, userIds);
  await tx.delete(listUserShares).where(eq(listUserShares.listId, target.id));
  if (ids.length) await tx.insert(listUserShares).values(ids.map((userId) => ({ listId: target.id, userId, createdBy: ownerId })));
}

/** Nutzer-Freigaben einer eigenen Tour/Liste vollstaendig ersetzen. false = nicht gefunden/nicht Besitzer. */
export async function setUserShares(ownerId: string, target: ShareTarget, userIds: readonly string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await ownsTarget(tx, ownerId, target))) return false;
    await replaceUserSharesTx(tx, ownerId, target, userIds);
    return true;
  });
}

/** Nutzer, an die eine eigene Tour/Liste freigegeben ist; null = nicht gefunden/nicht Besitzer. */
export async function getUserShares(ownerId: string, target: ShareTarget): Promise<PublicUser[] | null> {
  if (!(await ownsTarget(db, ownerId, target))) return null;
  if (target.kind === "tour") {
    return db
      .select({ id: users.id, name: publicUserNameSql })
      .from(tourUserShares)
      .innerJoin(users, eq(users.id, tourUserShares.userId))
      .where(eq(tourUserShares.tourId, target.id))
      .orderBy(asc(publicUserNameSql));
  }
  return db
    .select({ id: users.id, name: publicUserNameSql })
    .from(listUserShares)
    .innerJoin(users, eq(users.id, listUserShares.userId))
    .where(eq(listUserShares.listId, target.id))
    .orderBy(asc(publicUserNameSql));
}

async function setVisibilityTx(tx: TxFull, ownerId: string, target: ShareTarget, visibility: TourVisibility): Promise<boolean> {
  if (!isUuid(target.id)) return false;
  if (target.kind === "tour") {
    const rows = await tx
      .update(tours)
      .set({ visibility })
      .where(and(eq(tours.id, target.id), tourOwnedBy(ownerId)))
      .returning({ id: tours.id });
    return rows.length > 0;
  }
  const rows = await tx
    .update(tourLists)
    .set({ visibility })
    .where(and(eq(tourLists.id, target.id), listOwnedBy(ownerId)))
    .returning({ id: tourLists.id });
  return rows.length > 0;
}

/** Sichtbarkeit einer eigenen Tour/Liste setzen (`private` | `all_users`). */
export async function setVisibility(ownerId: string, target: ShareTarget, visibility: TourVisibility): Promise<boolean> {
  return setVisibilityTx(db, ownerId, target, visibility);
}

/**
 * Sichtbarkeit UND Nutzer-Freigaben in EINER Transaktion speichern (alles oder nichts).
 * false = nicht gefunden/nicht Besitzer (dann wurde nichts geaendert). Unbekannte Nutzer-IDs werden ignoriert.
 */
export async function saveShareState(ownerId: string, target: ShareTarget, visibility: TourVisibility, userIds: readonly string[]): Promise<boolean> {
  return db.transaction(async (tx) => {
    if (!(await setVisibilityTx(tx, ownerId, target, visibility))) return false;
    await replaceUserSharesTx(tx, ownerId, target, userIds);
    return true;
  });
}

export interface ShareState {
  visibility: TourVisibility;
  /** Einzeln freigegebene Nutzer. */
  users: PublicUser[];
  /** Alle anderen App-Nutzer (Auswahl im Teilen-Dialog). */
  candidates: PublicUser[];
}

/** Aktueller Freigabe-Zustand einer eigenen Tour/Liste fuer den Teilen-Dialog; null = nicht gefunden/nicht Besitzer. */
export async function getShareState(ownerId: string, target: ShareTarget): Promise<ShareState | null> {
  if (!(await ownsTarget(db, ownerId, target))) return null;
  const [visRow, shared, candidates] = await Promise.all([
    target.kind === "tour"
      ? db.select({ v: tours.visibility }).from(tours).where(eq(tours.id, target.id)).limit(1)
      : db.select({ v: tourLists.visibility }).from(tourLists).where(eq(tourLists.id, target.id)).limit(1),
    getUserShares(ownerId, target),
    listShareCandidates(ownerId),
  ]);
  return { visibility: visRow[0]?.v ?? "private", users: shared ?? [], candidates };
}
