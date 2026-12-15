/**
 * Reine Hilfsfunktionen fuer Einladungen (ohne DB, unit-getestet).
 */
import { createHash, randomBytes } from "node:crypto";

export const INVITE_TTL_DAYS = 7;

/** E-Mail-Adressen werden ueberall getrimmt und kleingeschrieben verglichen/gespeichert. */
export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

/** Zufaelliger Einladungs-Token (256 Bit, base64url). Nur im Link, nie in der DB. */
export function generateInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function inviteExpiry(from: Date = new Date()): Date {
  return new Date(from.getTime() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000);
}

export interface InviteLike {
  expiresAt: Date;
  usedAt: Date | null;
  revokedAt: Date | null;
}

export type InviteStatus = "open" | "used" | "revoked" | "expired";

export function inviteStatus(invite: InviteLike, now: Date = new Date()): InviteStatus {
  if (invite.usedAt) return "used";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt.getTime() <= now.getTime()) return "expired";
  return "open";
}
