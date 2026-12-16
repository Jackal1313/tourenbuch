/**
 * Berechtigungen – DIE eine Stelle fuer alle Zugriffsregeln.
 *
 * Es gibt keine RLS; jede Abfrage geht ueber Repository-Funktionen mit `userId`
 * (`lib/db/repos/*`), die die SQL-Varianten dieser Regeln verwenden. Neue Regeln
 * immer hier ergaenzen (pure Funktion + ggf. SQL-Praedikat) und in
 * `tests/unit/authz.test.ts` bzw. `tests/integration/rights-matrix.test.ts` abdecken.
 *
 * Touren lesen (canReadTour / tourReadableBy), angemeldete Nutzer:
 *   1. Besitzer
 *   2. visibility = 'all_users'      -> jeder angemeldete Nutzer
 *   3. `tour_user_shares`            -> einzeln freigegebene Nutzer
 *   4. `tour_companions.user_id`     -> App-Nutzer, die als Begleitung eingetragen sind
 *   5. Tour steht in einer Liste (`tour_list_items`), die der Nutzer lesen darf (listReadableBy) UND die
 *      dem Tour-Besitzer gehoert (tour_lists.owner_id = tours.owner_id)
 *   Admins haben KEINEN Sonderzugriff auf fremde Touren (Privatsphaere).
 *
 * Touren bearbeiten, loeschen, teilen (Nutzer, Sichtbarkeit, Links), als gemacht eintragen,
 * Fotos, Packliste, Begleitung, Huettenvorschlaege: nur der Besitzer.
 * Begleitung: eine als Begleitung eingetragene Person darf sich selbst entfernen
 * (`canRemoveSelfAsCompanion`), sonst nichts aendern.
 *
 * Listen (`tour_lists`) lesen (canReadList / listReadableBy): Besitzer, visibility = 'all_users',
 * `list_user_shares`. Bearbeiten, Touren hinzufuegen/entfernen/sortieren, teilen, loeschen: nur der
 * Besitzer; in eine Liste duerfen nur eigene Touren des Listen-Besitzers (`canAddTourToList`).
 * Wer eine Liste lesen darf, darf auch alle enthaltenen Touren lesen (siehe Punkt 5 oben).
 *
 * Geheime Links (`share_links`): eigener, getrennter Lesepfad ueber `lib/share-links.ts` (Token-Hash),
 * nie ueber Session-Rechte. Anlegen nur der Besitzer des Ziels, widerrufen nur der Ersteller.
 *
 * Tourfotos (`tour_photos`): lesbar, wenn die Tour lesbar ist (`canViewTourPhoto`); hochladen,
 * Unterschrift aendern und loeschen nur der Tour-Besitzer.
 * Strava: Verbindung und Eingang (`strava_inbox`) sieht und aendert nur der eigene Nutzer
 * (auch Admins nicht); importierte Touren gehoeren dem Besitzer der Eingangszeile.
 *
 * Huettenbesuche (`hut_visits`): strikt privat. Lesen, aendern und loeschen darf nur der Besitzer des
 * Besuchs, auch wenn der Besuch an eine fuer andere sichtbare Tour gebunden ist (kein Lesezugriff ueber
 * Touren, Listen oder Export). Begleitung am Besuch (`hut_visit_companions`) ist reine Information und
 * gibt keinen Zugriff. Einen Besuch an eine Tour binden darf der Besitzer nur, wenn er die Tour lesen kann.
 * Eigene Huetten (`huts_custom`): lesen alle, aendern Ersteller oder Admin, loeschen nur ohne Besuche.
 * Korrekturen (`hut_overrides`): persoenlich. Jeder angemeldete Nutzer setzt/entfernt nur eigene
 * Korrekturen (`user_id`); sie wirken nur fuer ihn (Katalog, Detail, Export, Karte/Filter), nie fuer
 * andere (kein globaler Effekt, z. B. kein untergeschobener Website-Link).
 */
import { sql, type SQL } from "drizzle-orm";
import { listUserShares, stravaInbox, tourCompanions, tourListItems, tourLists, tours, tourUserShares } from "./db/schema";
import type { TourVisibility } from "./types";

type MaybeUser = string | null | undefined;

// ---------------------------------------------------------------------------
// Listen: pure Regeln
// ---------------------------------------------------------------------------

/** Minimal noetige Daten einer Liste fuer Zugriffsentscheidungen. */
export interface ListAccessInfo {
  ownerId: string;
  visibility: TourVisibility;
  /** User-IDs aus `list_user_shares`. */
  sharedUserIds: readonly string[];
}

/** Darf `userId` die Liste (und damit ihre Touren) sehen? */
export function canReadList(userId: MaybeUser, list: ListAccessInfo): boolean {
  if (!userId) return false;
  if (list.ownerId === userId) return true;
  if (list.visibility === "all_users") return true;
  return list.sharedUserIds.includes(userId);
}

/** Liste umbenennen, Beschreibung, Touren hinzufuegen/entfernen/sortieren, loeschen: nur Besitzer. */
export function canEditList(userId: MaybeUser, list: { ownerId: string }): boolean {
  return Boolean(userId) && list.ownerId === userId;
}

/** Tour in Liste aufnehmen: Listen-Besitzer und nur eigene Touren. */
export function canAddTourToList(userId: MaybeUser, list: { ownerId: string }, tour: { ownerId: string }): boolean {
  return canEditList(userId, list) && tour.ownerId === userId;
}

// ---------------------------------------------------------------------------
// Touren: pure Regeln
// ---------------------------------------------------------------------------

/** Minimal noetige Daten einer Tour fuer Zugriffsentscheidungen. */
export interface TourAccessInfo {
  ownerId: string;
  visibility: TourVisibility;
  /** User-IDs aus `tour_user_shares`. */
  sharedUserIds: readonly string[];
  /** User-IDs aus `tour_companions` (nur App-Nutzer). */
  companionUserIds: readonly string[];
  /** Listen, in denen die Tour steht. */
  lists: readonly ListAccessInfo[];
}

/** Darf `userId` die Tour sehen? */
export function canReadTour(userId: MaybeUser, tour: TourAccessInfo): boolean {
  if (!userId) return false;
  if (tour.ownerId === userId) return true;
  if (tour.visibility === "all_users") return true;
  if (tour.sharedUserIds.includes(userId)) return true;
  if (tour.companionUserIds.includes(userId)) return true;
  // Nur Listen des Tour-Besitzers zaehlen (fremde Tour manuell in eine Liste eingefuegt gibt keinen Zugriff)
  return tour.lists.some((l) => l.ownerId === tour.ownerId && canReadList(userId, l));
}

export function canEditTour(userId: MaybeUser, tour: { ownerId: string }): boolean {
  return Boolean(userId) && tour.ownerId === userId;
}

export const canDeleteTour = canEditTour;
/** Freigaben verwalten (Nutzer, Sichtbarkeit, geheime Links) fuer Tour oder Liste: nur Besitzer. */
export const canManageShares = canEditTour;
export const canShareTour = canManageShares;
/** Idee als gemacht eintragen: nur Besitzer. */
export const canMarkTourDone = canEditTour;
/** Begleitung eintragen/aendern: nur Besitzer. */
export const canManageCompanions = canEditTour;
/** Packliste bearbeiten (hinzufuegen, abhaken, loeschen): nur Besitzer. */
export const canEditChecklist = canEditTour;
/** Huettenvorschlaege am Track und Besuchsbestaetigung (legen tour_huts/Besuche an): nur Besitzer. */
export const canManageHutSuggestions = canEditTour;

/** Sich selbst als Begleitung entfernen: nur die eingetragene Person (App-Nutzer). */
export function canRemoveSelfAsCompanion(userId: MaybeUser, companion: { userId: string | null }): boolean {
  return Boolean(userId) && companion.userId === userId;
}

/** Foto einer Tour sehen (auch als Blob): wer die Tour lesen darf. */
export const canViewTourPhoto = canReadTour;
/** Fotos hochladen, Unterschrift aendern, Fotos loeschen: nur der Tour-Besitzer. */
export const canManageTourPhotos = canEditTour;

/** Geheimen Link widerrufen: nur der Ersteller. */
export function canRevokeShareLink(userId: MaybeUser, link: { createdBy: string }): boolean {
  return Boolean(userId) && link.createdBy === userId;
}

// ---------------------------------------------------------------------------
// SQL-Praedikate (gleiche Regeln wie oben, fuer WHERE-Klauseln)
// ---------------------------------------------------------------------------

/**
 * WHERE-Bedingung "Liste ist fuer userId lesbar". Bezieht sich auf die Tabelle `tour_lists`
 * (muss in der Abfrage unter ihrem Namen vorkommen, kein Alias).
 */
export function listReadableBy(userId: string): SQL {
  return sql`(
    ${tourLists.ownerId} = ${userId}
    or ${tourLists.visibility} = 'all_users'
    or exists (
      select 1 from ${listUserShares}
      where ${listUserShares.listId} = ${tourLists.id} and ${listUserShares.userId} = ${userId}
    )
  )`;
}

/** WHERE-Bedingung "Liste gehoert userId". */
export function listOwnedBy(userId: string): SQL {
  return sql`${tourLists.ownerId} = ${userId}`;
}

/**
 * WHERE-Bedingung "Tour ist fuer userId lesbar". Bezieht sich auf die Tabelle `tours`
 * (muss in der Abfrage unter ihrem Namen vorkommen, kein Alias).
 */
export function tourReadableBy(userId: string): SQL {
  return sql`(
    ${tours.ownerId} = ${userId}
    or ${tours.visibility} = 'all_users'
    or exists (
      select 1 from ${tourUserShares}
      where ${tourUserShares.tourId} = ${tours.id} and ${tourUserShares.userId} = ${userId}
    )
    or exists (
      select 1 from ${tourCompanions}
      where ${tourCompanions.tourId} = ${tours.id} and ${tourCompanions.userId} = ${userId}
    )
    or exists (
      select 1 from ${tourListItems}
      join ${tourLists} on ${tourLists.id} = ${tourListItems.listId}
      where ${tourListItems.tourId} = ${tours.id}
        and ${tourLists.ownerId} = ${tours.ownerId}
        and ${listReadableBy(userId)}
    )
  )`;
}

/** WHERE-Bedingung "Tour gehoert userId". */
export function tourOwnedBy(userId: string): SQL {
  return sql`${tours.ownerId} = ${userId}`;
}

// ---------------------------------------------------------------------------
// Huetten
// ---------------------------------------------------------------------------

/** Eigene Huettenbesuche bearbeiten/loeschen (inkl. Begleitung am Besuch). */
export function canEditHutVisit(userId: string | null | undefined, visit: { userId: string }): boolean {
  return Boolean(userId) && visit.userId === userId;
}

/** Besuch mit einer Tour verknuepfen: nur wenn der Nutzer die Tour sehen darf. */
export function canLinkVisitToTour(userId: string | null | undefined, tourReadable: boolean): boolean {
  return Boolean(userId) && tourReadable;
}

/** Korrekturen/Notizen am Huettenkatalog: jeder angemeldete Nutzer, nur fuer sich selbst sichtbar. */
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
