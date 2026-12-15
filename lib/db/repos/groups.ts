/**
 * Gruppen-Repository. Gruppen sind nur fuer Mitglieder sichtbar; verwalten (umbenennen, Mitglieder,
 * loeschen) darf nur der Gruppen-Owner (Regeln: `lib/authz.ts`). Mitglieder werden per E-Mail
 * hinzugefuegt und muessen bereits ein Konto haben (kein Einladungsversand).
 */
import "server-only";
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { canLeaveGroup, canManageGroup } from "../../authz";
import { normalizeEmail } from "../../invite-token";
import type { GroupRole } from "../../types";
import { db } from "../index";
import { groupMembers, groups, tours, tourShares, users } from "../schema";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export interface GroupMemberView {
  userId: string;
  name: string;
  email: string;
  role: GroupRole;
}

export interface GroupView {
  id: string;
  name: string;
  description: string | null;
  members: GroupMemberView[];
  /** Rolle des Anfragenden in dieser Gruppe. */
  myRole: GroupRole;
}

const nameExpr = sql<string>`coalesce(${users.displayName}, ${users.name}, split_part(${users.email}, '@', 1))`;

/** Alle Gruppen, in denen `userId` Mitglied ist, mit Mitgliedern. */
export async function listGroupsForUser(userId: string): Promise<GroupView[]> {
  const mine = await db
    .select({ id: groups.id, name: groups.name, description: groups.description, createdAt: groups.createdAt })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .where(eq(groupMembers.userId, userId))
    .orderBy(asc(groups.name));
  if (!mine.length) return [];
  const memberRows = await db
    .select({ groupId: groupMembers.groupId, userId: groupMembers.userId, role: groupMembers.role, name: nameExpr, email: users.email })
    .from(groupMembers)
    .innerJoin(users, eq(users.id, groupMembers.userId))
    .where(inArray(groupMembers.groupId, mine.map((g) => g.id)))
    .orderBy(asc(groupMembers.joinedAt));
  return mine.map((g) => {
    const members = memberRows
      .filter((m) => m.groupId === g.id)
      .map((m) => ({ userId: m.userId, name: m.name, email: m.email, role: m.role }))
      .sort((a, b) => (a.role === b.role ? a.name.localeCompare(b.name, "de") : a.role === "owner" ? -1 : 1));
    return { id: g.id, name: g.name, description: g.description, members, myRole: members.find((m) => m.userId === userId)?.role ?? "member" };
  });
}

/** Einfache Auswahlliste (id, name) der Gruppen von `userId`, z. B. fuer das Tourformular. */
export async function listGroupOptions(userId: string): Promise<{ id: string; name: string }[]> {
  return db
    .select({ id: groups.id, name: groups.name })
    .from(groups)
    .innerJoin(groupMembers, eq(groupMembers.groupId, groups.id))
    .where(eq(groupMembers.userId, userId))
    .orderBy(asc(groups.name));
}

async function membersOf(groupId: string) {
  return db.select({ userId: groupMembers.userId, role: groupMembers.role }).from(groupMembers).where(eq(groupMembers.groupId, groupId));
}

export type GroupResult = { ok: true } | { ok: false; error: string };
const NOT_ALLOWED: GroupResult = { ok: false, error: "Gruppe nicht gefunden oder keine Berechtigung." };

/** Neue Gruppe; der Ersteller wird Owner. */
export async function createGroup(userId: string, name: string, description?: string | null): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    const [g] = await tx
      .insert(groups)
      .values({ name: name.trim(), description: description?.trim() || null, createdBy: userId })
      .returning({ id: groups.id });
    await tx.insert(groupMembers).values({ groupId: g!.id, userId, role: "owner" });
    return { id: g!.id };
  });
}

export async function renameGroup(userId: string, groupId: string, name: string, description?: string | null): Promise<GroupResult> {
  if (!isUuid(groupId)) return NOT_ALLOWED;
  if (!canManageGroup({ id: userId }, await membersOf(groupId))) return NOT_ALLOWED;
  await db.update(groups).set({ name: name.trim(), description: description?.trim() || null }).where(eq(groups.id, groupId));
  return { ok: true };
}

/** Mitglied per E-Mail hinzufuegen (nur bestehende Nutzer, nur Owner). */
export async function addMemberByEmail(userId: string, groupId: string, email: string): Promise<GroupResult> {
  if (!isUuid(groupId)) return NOT_ALLOWED;
  const members = await membersOf(groupId);
  if (!canManageGroup({ id: userId }, members)) return NOT_ALLOWED;
  const [target] = await db.select({ id: users.id }).from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  if (!target) return { ok: false, error: "Zu dieser E-Mail-Adresse gibt es kein Konto. Es können nur bestehende Nutzer hinzugefügt werden." };
  if (members.some((m) => m.userId === target.id)) return { ok: false, error: "Diese Person ist bereits Mitglied." };
  await db.insert(groupMembers).values({ groupId, userId: target.id, role: "member" });
  return { ok: true };
}

/** Freigaben, die `memberId` als Tour-Besitzer fuer die Gruppe erteilt hat, entziehen (Mitglied weg). */
async function dropSharesOfMember(tx: Pick<typeof db, "delete">, groupId: string, memberId: string) {
  await tx
    .delete(tourShares)
    .where(
      and(
        eq(tourShares.groupId, groupId),
        inArray(tourShares.tourId, db.select({ id: tours.id }).from(tours).where(eq(tours.ownerId, memberId))),
      ),
    );
}

/** Mitglied entfernen (nur Owner; der Owner selbst kann nicht entfernt werden). */
export async function removeMember(userId: string, groupId: string, memberId: string): Promise<GroupResult> {
  if (!isUuid(groupId)) return NOT_ALLOWED;
  const members = await membersOf(groupId);
  if (!canManageGroup({ id: userId }, members)) return NOT_ALLOWED;
  const target = members.find((m) => m.userId === memberId);
  if (!target) return { ok: false, error: "Diese Person ist kein Mitglied." };
  if (target.role === "owner") return { ok: false, error: "Der Besitzer kann nicht entfernt werden. Lösche stattdessen die Gruppe." };
  await db.transaction(async (tx) => {
    await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, memberId)));
    await dropSharesOfMember(tx, groupId, memberId);
  });
  return { ok: true };
}

/** Gruppe verlassen (Mitglieder; der Owner muss loeschen). */
export async function leaveGroup(userId: string, groupId: string): Promise<GroupResult> {
  if (!isUuid(groupId)) return NOT_ALLOWED;
  const members = await membersOf(groupId);
  if (!canLeaveGroup(userId, members)) {
    return members.some((m) => m.userId === userId)
      ? { ok: false, error: "Der Besitzer kann die Gruppe nicht verlassen. Lösche sie stattdessen." }
      : NOT_ALLOWED;
  }
  await db.transaction(async (tx) => {
    await tx.delete(groupMembers).where(and(eq(groupMembers.groupId, groupId), eq(groupMembers.userId, userId)));
    await dropSharesOfMember(tx, groupId, userId);
  });
  return { ok: true };
}

/** Gruppe loeschen (nur Owner); Freigaben verschwinden per Cascade. */
export async function deleteGroup(userId: string, groupId: string): Promise<GroupResult> {
  if (!isUuid(groupId)) return NOT_ALLOWED;
  if (!canManageGroup({ id: userId }, await membersOf(groupId))) return NOT_ALLOWED;
  await db.delete(groups).where(eq(groups.id, groupId));
  return { ok: true };
}
