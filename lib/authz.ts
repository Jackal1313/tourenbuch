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
 * Touren bearbeiten/loeschen/teilen/als gemacht markieren: nur der Besitzer.
 * Teilnehmer einladen/entfernen: nur der Besitzer; Teilnahme zu-/absagen: nur der Teilnehmer selbst.
 * Packliste: Besitzer und Teilnehmer, die nicht abgesagt haben.
 * Teilen an Gruppen: nur an Gruppen, in denen der Besitzer selbst Mitglied ist.
 * Gruppen: sichtbar nur fuer Mitglieder, verwalten/loeschen nur der Gruppen-Owner (Admins haben
 * KEINEN Sonderzugriff), verlassen darf jedes Mitglied ausser dem Owner.
 * Wunschliste: nur eigene Eintraege.
 * Tourfotos (`tour_photos`): lesbar, wenn die Tour lesbar ist (`canViewTourPhoto`); hochladen,
 * Unterschrift aendern und loeschen nur der Tour-Besitzer.
 * Strava: Verbindung und Eingang (`strava_inbox`) sieht und aendert nur der eigene Nutzer
 * (auch Admins nicht); importierte Touren gehoeren dem Besitzer der Eingangszeile.
 *
 * Huettenbesuche (`hut_visits`): privat. Lesen darf der Besitzer; andere Nutzer nur, wenn der Besuch
 * an eine Tour gebunden ist (`tour_id`) und diese Tour fuer den Betrachter sichtbar ist (gleiche
 * Regeln wie `canReadTour`, also Teilnehmer/Gruppenfreigabe/alle Nutzer). Aendern/Loeschen: nur der
 * Besitzer. Einen Besuch an eine Tour binden darf nur, wer die Tour lesen kann.
 * Eigene Huetten (`huts_custom`): lesen alle, aendern Ersteller oder Admin, loeschen nur ohne Besuche.
 * Korrekturen (`hut_overrides`): jeder angemeldete Nutzer darf setzen/entfernen; wirken fuer alle.
 */
import { sql, type SQL } from "drizzle-orm";
import { groupMembers, hutVisits, stravaInbox, tourParticipants, tours, tourShares } from "./db/schema";
import type { GroupRole, ParticipantStatus, TourVisibility } from "./types";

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

/** Teilnehmerliste verwalten (einladen/entfernen): nur Besitzer. */
export const canManageParticipants = canEditTour;
/** Plan -> "gemacht" markieren: nur Besitzer. */
export const canMarkTourDone = canEditTour;
/** Huettenvorschlaege am Track und Besuchsbestaetigung (legen tour_huts/Besuche an): nur Besitzer. */
export const canManageHutSuggestions = canEditTour;

export interface TourCollabInfo {
  ownerId: string;
  participants: readonly { userId: string; status: ParticipantStatus }[];
}

/** Packliste bearbeiten (hinzufuegen, abhaken, loeschen): Besitzer und Teilnehmer, die nicht abgesagt haben. */
export function canEditChecklist(userId: string | null | undefined, tour: TourCollabInfo): boolean {
  if (!userId) return false;
  if (tour.ownerId === userId) return true;
  return tour.participants.some((p) => p.userId === userId && p.status !== "declined");
}

/**
 * Gruppen, an die `ownerId` die Tour teilen darf: Schnittmenge aus gewuenschten Gruppen und
 * den Gruppen, in denen der Besitzer Mitglied ist (Reihenfolge der Anfrage, ohne Duplikate).
 */
export function shareableGroupIds(requested: readonly string[], ownerGroupIds: readonly string[]): string[] {
  const allowed = new Set(ownerGroupIds);
  return [...new Set(requested)].filter((g) => allowed.has(g));
}

/** Foto einer Tour sehen (auch als Blob): wer die Tour lesen darf. */
export const canViewTourPhoto = canReadTour;
/** Fotos hochladen, Unterschrift aendern, Fotos loeschen: nur der Tour-Besitzer. */
export const canManageTourPhotos = canEditTour;

/** Wunschliste: nur eigene Eintraege lesen/aendern/loeschen/umwandeln. */
export function canEditWishlistItem(userId: string | null | undefined, item: { userId: string }): boolean {
  return Boolean(userId) && item.userId === userId;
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

/**
 * WHERE-Bedingung "Huettenbesuch ist fuer userId lesbar" (Tabelle `hut_visits` unter ihrem Namen):
 * eigener Besuch oder Besuch an einer Tour, die `userId` lesen darf.
 */
export function hutVisitReadableBy(userId: string): SQL {
  return sql`(
    ${hutVisits.userId} = ${userId}
    or (
      ${hutVisits.tourId} is not null and exists (
        select 1 from ${tours} where ${tours.id} = ${hutVisits.tourId} and ${tourReadableBy(userId)}
      )
    )
  )`;
}

// ---------------------------------------------------------------------------
// Gruppen
// ---------------------------------------------------------------------------

export interface GroupMembershipInfo {
  userId: string;
  role: GroupRole;
}

/** Gruppe umbenennen, Mitglieder verwalten, loeschen: nur der Gruppen-Owner (auch Admins nicht). */
export function canManageGroup(
  user: { id: string } | null | undefined,
  members: readonly GroupMembershipInfo[],
): boolean {
  if (!user) return false;
  return members.some((m) => m.userId === user.id && m.role === "owner");
}

export const canDeleteGroup = canManageGroup;

/** Gruppe verlassen: jedes Mitglied ausser dem Owner (der muss die Gruppe loeschen). */
export function canLeaveGroup(userId: string | null | undefined, members: readonly GroupMembershipInfo[]): boolean {
  return Boolean(userId) && members.some((m) => m.userId === userId && m.role !== "owner");
}

/** Gruppe und Mitgliederliste sehen: nur Mitglieder. */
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

/**
 * Huettenbesuch lesen: eigener Besuch immer, fremder nur ueber eine fuer den Betrachter sichtbare Tour.
 * @param tourReadable Ergebnis von `canReadTour` fuer die verknuepfte Tour (false/undefined ohne Tour).
 */
export function canReadHutVisit(
  userId: string | null | undefined,
  visit: { userId: string; tourId: string | null },
  tourReadable: boolean | undefined,
): boolean {
  if (!userId) return false;
  if (visit.userId === userId) return true;
  return visit.tourId != null && Boolean(tourReadable);
}

/** Besuch mit einer Tour verknuepfen: nur wenn der Nutzer die Tour sehen darf. */
export function canLinkVisitToTour(userId: string | null | undefined, tourReadable: boolean): boolean {
  return Boolean(userId) && tourReadable;
}

/** Korrekturen/Notizen am Huettenkatalog: jeder angemeldete Nutzer (wirken fuer alle). */
export function canEditHutOverride(userId: string | null | undefined): boolean {
  return Boolean(userId);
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
// Strava
// ---------------------------------------------------------------------------

/** Strava-Eingangszeile sehen/uebernehmen/ignorieren: nur der eigene Nutzer. */
export function canAccessStravaInboxItem(userId: string | null | undefined, item: { userId: string }): boolean {
  return Boolean(userId) && item.userId === userId;
}

/** WHERE-Bedingung "Eingangszeile gehoert userId" (Tabelle `strava_inbox`). */
export function stravaInboxOwnedBy(userId: string): SQL {
  return sql`${stravaInbox.userId} = ${userId}`;
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

export function canManageInvites(user: { isAdmin?: boolean } | null | undefined): boolean {
  return Boolean(user?.isAdmin);
}
