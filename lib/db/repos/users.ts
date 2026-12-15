import "server-only";
import { asc, eq, sql } from "drizzle-orm";
import { db } from "../index";
import { users } from "../schema";
import { normalizeEmail } from "../../invite-token";
import type { SessionUser } from "../../types";

export type UserRow = typeof users.$inferSelect;

export async function getUserByEmail(email: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.email, normalizeEmail(email))).limit(1);
  return row ?? null;
}

export async function getUserById(id: string): Promise<UserRow | null> {
  const [row] = await db.select().from(users).where(eq(users.id, id)).limit(1);
  return row ?? null;
}

/**
 * Anzeigename fuer andere Nutzer OHNE E-Mail-Adresse (Teilen, Begleitung, geteilte Listen):
 * displayName > name > "Ohne Namen".
 */
export const publicUserNameSql = sql<string>`coalesce(nullif(${users.displayName}, ''), nullif(${users.name}, ''), 'Ohne Namen')`;

/** Alle Nutzer (max. ~5) fuer Admin-Auswahllisten (mit E-Mail). */
export async function listUsers() {
  return db
    .select({ id: users.id, email: users.email, name: users.name, displayName: users.displayName })
    .from(users)
    .orderBy(asc(users.email));
}

export function toSessionUser(row: Pick<UserRow, "id" | "email" | "name" | "displayName" | "isAdmin">): SessionUser {
  return { id: row.id, email: row.email, name: row.name, displayName: row.displayName, isAdmin: row.isAdmin };
}

/** Anzeigename: displayName > name > Teil vor dem @. */
export function userLabel(u: { displayName?: string | null; name?: string | null; email: string }): string {
  return u.displayName || u.name || u.email.split("@")[0];
}

/** Anzeigename setzen (leer = zurueck auf Namen/E-Mail-Teil). */
export async function updateUserDisplayName(userId: string, displayName: string | null): Promise<void> {
  await db.update(users).set({ displayName }).where(eq(users.id, userId));
}
