/**
 * Teilnehmer geplanter (und gemachter) Touren. Regeln in `lib/authz.ts`:
 * Besitzer laedt ein/entfernt, Teilnehmer antworten nur fuer sich selbst.
 * Teilnehmer sehen die Tour immer (`tourReadableBy`).
 */
import "server-only";
import { and, asc, eq, sql } from "drizzle-orm";
import { canEditTour, canRespondToParticipation, tourReadableBy } from "../../authz";
import type { ParticipantStatus } from "../../types";
import { db } from "../index";
import { tourParticipants, tours, users } from "../schema";

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export interface ParticipantView {
  userId: string;
  name: string;
  status: ParticipantStatus;
  respondedAt: Date | null;
}

export type ParticipantResult = { ok: true } | { ok: false; error: string };
const NOT_FOUND: ParticipantResult = { ok: false, error: "Tour nicht gefunden oder keine Berechtigung." };

/** Teilnehmerliste einer fuer `userId` lesbaren Tour (sonst leer). */
export async function listParticipants(userId: string, tourId: string): Promise<ParticipantView[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({
      userId: tourParticipants.userId,
      status: tourParticipants.status,
      respondedAt: tourParticipants.respondedAt,
      name: sql<string>`coalesce(${users.displayName}, ${users.name}, split_part(${users.email}, '@', 1))`,
    })
    .from(tourParticipants)
    .innerJoin(tours, eq(tours.id, tourParticipants.tourId))
    .innerJoin(users, eq(users.id, tourParticipants.userId))
    .where(and(eq(tourParticipants.tourId, tourId), tourReadableBy(userId)))
    .orderBy(asc(tourParticipants.createdAt));
  return rows;
}

/** Nutzer, die als Teilnehmer eingeladen werden koennen (alle ausser dem Besitzer und bereits Eingeladenen). */
export async function listInvitableUsers(userId: string, tourId: string): Promise<{ id: string; name: string }[]> {
  if (!isUuid(tourId)) return [];
  const [tour] = await db.select({ ownerId: tours.ownerId }).from(tours).where(eq(tours.id, tourId)).limit(1);
  if (!tour || !canEditTour(userId, tour)) return [];
  const rows = await db
    .select({ id: users.id, name: sql<string>`coalesce(${users.displayName}, ${users.name}, split_part(${users.email}, '@', 1))` })
    .from(users)
    .where(
      sql`${users.id} <> ${tour.ownerId} and not exists (select 1 from ${tourParticipants} where ${tourParticipants.tourId} = ${tourId} and ${tourParticipants.userId} = ${users.id})`,
    )
    .orderBy(asc(users.email));
  return rows;
}

/** Nutzer einladen (nur Besitzer). Status startet mit `invited`; erneutes Einladen aendert nichts. */
export async function inviteParticipant(userId: string, tourId: string, inviteeId: string): Promise<ParticipantResult> {
  if (!isUuid(tourId)) return NOT_FOUND;
  const [tour] = await db.select({ ownerId: tours.ownerId }).from(tours).where(eq(tours.id, tourId)).limit(1);
  if (!tour || !canEditTour(userId, tour)) return NOT_FOUND;
  if (inviteeId === tour.ownerId) return { ok: false, error: "Der Besitzer nimmt automatisch teil." };
  const [invitee] = await db.select({ id: users.id }).from(users).where(eq(users.id, inviteeId)).limit(1);
  if (!invitee) return { ok: false, error: "Nutzer nicht gefunden." };
  await db
    .insert(tourParticipants)
    .values({ tourId, userId: inviteeId, status: "invited", invitedBy: userId })
    .onConflictDoNothing();
  return { ok: true };
}

/** Teilnehmer entfernen (nur Besitzer). */
export async function removeParticipant(userId: string, tourId: string, participantId: string): Promise<ParticipantResult> {
  if (!isUuid(tourId)) return NOT_FOUND;
  const [tour] = await db.select({ ownerId: tours.ownerId }).from(tours).where(eq(tours.id, tourId)).limit(1);
  if (!tour || !canEditTour(userId, tour)) return NOT_FOUND;
  await db.delete(tourParticipants).where(and(eq(tourParticipants.tourId, tourId), eq(tourParticipants.userId, participantId)));
  return { ok: true };
}

export const RESPONSE_STATUSES = ["accepted", "maybe", "declined"] as const satisfies readonly ParticipantStatus[];

/** Eigene Zusage/Absage/Vielleicht; nur wenn der Nutzer eingeladen wurde. */
export async function respondToInvitation(userId: string, tourId: string, status: (typeof RESPONSE_STATUSES)[number]): Promise<ParticipantResult> {
  if (!isUuid(tourId)) return NOT_FOUND;
  if (!RESPONSE_STATUSES.includes(status)) return { ok: false, error: "Ungültiger Status." };
  const [row] = await db
    .select({ userId: tourParticipants.userId })
    .from(tourParticipants)
    .where(and(eq(tourParticipants.tourId, tourId), eq(tourParticipants.userId, userId)))
    .limit(1);
  if (!row || !canRespondToParticipation(userId, row)) return { ok: false, error: "Du bist zu dieser Tour nicht eingeladen." };
  await db
    .update(tourParticipants)
    .set({ status, respondedAt: new Date() })
    .where(and(eq(tourParticipants.tourId, tourId), eq(tourParticipants.userId, userId)));
  return { ok: true };
}

/** Offene Einladungen des Nutzers (fuer einen Hinweis in der Tourenliste). */
export async function countOpenInvitations(userId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(tourParticipants)
    .innerJoin(tours, eq(tours.id, tourParticipants.tourId))
    .where(and(eq(tourParticipants.userId, userId), eq(tourParticipants.status, "invited"), eq(tours.status, "planned")));
  return r?.n ?? 0;
}
