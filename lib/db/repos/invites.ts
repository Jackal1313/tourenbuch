/**
 * Datenzugriff fuer Einladungen. Geschaeftslogik (Mailversand): `lib/invites.ts`.
 */
import "server-only";
import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { db } from "../index";
import { invites, users } from "../schema";
import { hashInviteToken, inviteExpiry, normalizeEmail } from "../../invite-token";

export type InviteRow = typeof invites.$inferSelect;

const isOpen = () => and(isNull(invites.usedAt), isNull(invites.revokedAt), gt(invites.expiresAt, sql`now()`));

export async function insertInvite(input: { email: string; token: string; invitedBy: string | null }) {
  const [row] = await db
    .insert(invites)
    .values({
      email: normalizeEmail(input.email),
      tokenHash: hashInviteToken(input.token),
      invitedBy: input.invitedBy,
      expiresAt: inviteExpiry(),
    })
    .returning();
  return row;
}

/** Offene Einladung zu einem Klartext-Token (Link aus der E-Mail), sonst null. */
export async function findOpenInviteByToken(token: string): Promise<InviteRow | null> {
  const [row] = await db
    .select()
    .from(invites)
    .where(and(eq(invites.tokenHash, hashInviteToken(token)), isOpen()))
    .limit(1);
  return row ?? null;
}

export async function hasOpenInviteForEmail(email: string): Promise<boolean> {
  const [row] = await db
    .select({ id: invites.id })
    .from(invites)
    .where(and(eq(invites.email, normalizeEmail(email)), isOpen()))
    .limit(1);
  return Boolean(row);
}

/**
 * Markiert die offenen Einladungen dieser E-Mail atomar als benutzt.
 * Liefert true, wenn mindestens eine gueltige Einladung existierte.
 */
export async function consumeInvitesForEmail(email: string): Promise<boolean> {
  const rows = await db
    .update(invites)
    .set({ usedAt: new Date() })
    .where(and(eq(invites.email, normalizeEmail(email)), isOpen()))
    .returning({ id: invites.id });
  return rows.length > 0;
}

export async function listOpenInvites() {
  return db
    .select({
      id: invites.id,
      email: invites.email,
      createdAt: invites.createdAt,
      expiresAt: invites.expiresAt,
      invitedByEmail: users.email,
    })
    .from(invites)
    .leftJoin(users, eq(users.id, invites.invitedBy))
    .where(isOpen())
    .orderBy(desc(invites.createdAt));
}

export async function revokeInvite(id: string): Promise<boolean> {
  const rows = await db
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(and(eq(invites.id, id), isNull(invites.usedAt), isNull(invites.revokedAt)))
    .returning({ id: invites.id });
  return rows.length > 0;
}

/** Offene Einladungen einer E-Mail widerrufen (vor erneutem Einladen). */
export async function revokeOpenInvitesForEmail(email: string): Promise<void> {
  await db
    .update(invites)
    .set({ revokedAt: new Date() })
    .where(and(eq(invites.email, normalizeEmail(email)), isOpen()));
}

/**
 * Neue Einladung anlegen und alle bisher offenen fuer dieselbe Adresse widerrufen – in einer
 * Transaktion, serialisiert je Adresse (Advisory-Lock): parallel nie zwei offene Einladungen.
 */
export async function replaceOpenInvite(input: { email: string; token: string; invitedBy: string | null }) {
  const email = normalizeEmail(input.email);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`invite:${email}`}))`);
    await tx
      .update(invites)
      .set({ revokedAt: new Date() })
      .where(and(eq(invites.email, email), isOpen()));
    const [row] = await tx
      .insert(invites)
      .values({ email, tokenHash: hashInviteToken(input.token), invitedBy: input.invitedBy, expiresAt: inviteExpiry() })
      .returning();
    return row!;
  });
}
