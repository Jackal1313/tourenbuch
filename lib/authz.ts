/**
 * Berechtigungen – DIE eine Stelle fuer alle Zugriffsregeln.
 *
 * Es gibt keine RLS; jede Abfrage geht ueber Repository-Funktionen mit `userId`
 * (`lib/db/repos/*`), die die SQL-Varianten dieser Regeln verwenden. Neue Regeln
 * immer hier ergaenzen (pure Funktion + ggf. SQL-Praedikat) und in
 * `tests/unit/authz.test.ts` abdecken.
 *
 * Touren lesen (canReadTour / tourReadableBy):
 *   1. Besitzer
 *   2. Teilnehmer (`tour_participants`, egal welcher Status)
 *   3. visibility = 'groups'    -> Mitglieder einer Gruppe aus `tour_shares`
 *   4. visibility = 'all_users' -> jeder angemeldete Nutzer
 *   Admins haben KEINEN Sonderzugriff auf fremde Touren (Privatsphaere).
 *
 * Touren bearbeiten/loeschen/teilen: nur der Besitzer.
 * Teilnahme zu-/absagen: nur der Teilnehmer selbst.
 */
import { sql, type SQL } from "drizzle-orm";
import { groupMembers, tourParticipants, tours, tourShares } from "./db/schema";
import type { GroupRole, TourVisibility } from "./types";

// ---------------------------------------------------------------------------
// Touren: pure Regeln
// ---------------------------------------------------------------------------

/** Minimal noetige Daten einer Tour fuer Zugriffsentscheidungen. */
export interface TourAccessInfo {
  ownerId: string;
  visibility: TourVisibility;
  /** User-IDs aus `tour_participants`. */
  participantIds: readonly string[];
  /** Gruppen-IDs aus `tour_shares`. */
  sharedGroupIds: readonly string[];
}

/**
 * Darf `userId` die Tour sehen?
 * @param userGroupIds Gruppen, in denen der Nutzer Mitglied ist (`group_members`).
 */
export function canReadTour(
  userId: string | null | undefined,
  tour: TourAccessInfo,
  userGroupIds: readonly string[] = [],
): boolean {
  if (!userId) return false;
  if (tour.ownerId === userId) return true;
  if (tour.participantIds.includes(userId)) return true;
  if (tour.visibility === "all_users") return true;
  if (tour.visibility === "groups") {
    return tour.sharedGroupIds.some((g) => userGroupIds.includes(g));
  }
  return false;
}

export function canEditTour(userId: string | null | undefined, tour: Pick<TourAccessInfo, "ownerId">): boolean {
  return Boolean(userId) && tour.ownerId === userId;
}

export const canDeleteTour = canEditTour;
/** Freigaben (Gruppen, Sichtbarkeit) und Teilnehmerliste verwalten. */
export const canShareTour = canEditTour;

/** Eigene Teilnahme (Zu-/Absage) aendern. */
export function canRespondToParticipation(userId: string | null | undefined, participant: { userId: string }): boolean {
  return Boolean(userId) && participant.userId === userId;
}

// ---------------------------------------------------------------------------
// Touren: SQL-Praedikat (gleiche Regeln wie canReadTour, fuer WHERE-Klauseln)
// ---------------------------------------------------------------------------

/**
 * WHERE-Bedingung "Tour ist fuer userId lesbar". Bezieht sich auf die Tabelle `tours`
 * (muss in der Abfrage unter ihrem Namen vorkommen, kein Alias).
 */
export function tourReadableBy(userId: string): SQL {
  return sql`(
    ${tours.ownerId} = ${userId}
    or ${tours.visibility} = 'all_users'
    or exists (
      select 1 from ${tourParticipants}
      where ${tourParticipants.tourId} = ${tours.id} and ${tourParticipants.userId} = ${userId}
    )
    or (
      ${tours.visibility} = 'groups' and exists (
        select 1 from ${tourShares}
        join ${groupMembers} on ${groupMembers.groupId} = ${tourShares.groupId}
        where ${tourShares.tourId} = ${tours.id} and ${groupMembers.userId} = ${userId}
      )
    )
  )`;
}

/** WHERE-Bedingung "Tour gehoert userId". */
export function tourOwnedBy(userId: string): SQL {
  return sql`${tours.ownerId} = ${userId}`;
}

// ---------------------------------------------------------------------------
// Gruppen
// ---------------------------------------------------------------------------

export interface GroupMembershipInfo {
  userId: string;
  role: GroupRole;
}

/** Gruppe umbenennen, Mitglieder verwalten, loeschen: Gruppen-Owner oder Admin. */
export function canManageGroup(
  user: { id: string; isAdmin?: boolean } | null | undefined,
  members: readonly GroupMembershipInfo[],
): boolean {
  if (!user) return false;
  if (user.isAdmin) return true;
  return members.some((m) => m.userId === user.id && m.role === "owner");
}

export function isGroupMember(userId: string | null | undefined, members: readonly GroupMembershipInfo[]): boolean {
  return Boolean(userId) && members.some((m) => m.userId === userId);
}

// ---------------------------------------------------------------------------
// Huetten
// ---------------------------------------------------------------------------

/** Eigene Huettenbesuche bearbeiten/loeschen. */
export function canEditHutVisit(userId: string | null | undefined, visit: { userId: string }): boolean {
  return Boolean(userId) && visit.userId === userId;
}

/** Eigene Huetten-Eintraege (`huts_custom`): Ersteller oder Admin. */
export function canEditCustomHut(
  user: { id: string; isAdmin?: boolean } | null | undefined,
  hut: { createdBy: string | null },
): boolean {
  if (!user) return false;
  return Boolean(user.isAdmin) || hut.createdBy === user.id;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export function canManageInvites(user: { isAdmin?: boolean } | null | undefined): boolean {
  return Boolean(user?.isAdmin);
}
