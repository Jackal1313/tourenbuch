/**
 * Zugriff auf den angemeldeten Nutzer in Server Components, Server Actions und Route Handlern.
 *
 * - `getCurrentUser()`  -> SessionUser | null
 * - `requireUser()`     -> SessionUser, sonst Redirect auf /login
 * - `requireAdmin()`    -> SessionUser mit isAdmin, sonst 404
 *
 * Der Proxy (`proxy.ts`) prueft nur, ob ein Session-Cookie existiert (optimistisch);
 * die echte Pruefung passiert hier gegen die Datenbank.
 */
import "server-only";
import { cache } from "react";
import { notFound, redirect } from "next/navigation";
import { auth } from "./auth";
import type { SessionUser } from "./types";

export const getCurrentUser = cache(async (): Promise<SessionUser | null> => {
  const session = await auth();
  const u = session?.user;
  if (!u?.id || !u.email) return null;
  return {
    id: u.id,
    email: u.email,
    name: u.name ?? null,
    displayName: u.displayName ?? null,
    isAdmin: Boolean(u.isAdmin),
  };
});

export async function requireUser(): Promise<SessionUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  return user;
}

export async function requireAdmin(): Promise<SessionUser> {
  const user = await requireUser();
  if (!user.isAdmin) notFound();
  return user;
}
