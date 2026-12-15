/**
 * Geheime Freigabe-Links (`/s/<token>`): eigener Lesepfad fuer Aussenstehende, NIE ueber
 * Session-Rechte. Der Token besteht aus 32 Zufallsbytes (base64url, 43 Zeichen); in der DB steht
 * nur sein SHA-256 (hex). Unbekannte, abgelaufene und widerrufene Tokens werden einheitlich mit
 * `null` beantwortet (Aufrufer: immer dasselbe 404).
 * Anlegen/Widerrufen/Auflisten: `lib/db/repos/share-links.ts`.
 */
import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { eq } from "drizzle-orm";
import { db } from "./db";
import { shareLinks } from "./db/schema";
import type { ShareLinkKind } from "./types";

export const SHARE_TOKEN_BYTES = 32;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/;

/** Anzeige-Optionen eines Links (Voreinstellung: Notizen und Fotos an, Begleitung und GPX aus). */
export interface ShareLinkOptions {
  showNotes: boolean;
  showPhotos: boolean;
  showCompanions: boolean;
  allowGpx: boolean;
}

export const DEFAULT_SHARE_LINK_OPTIONS: ShareLinkOptions = {
  showNotes: true,
  showPhotos: true,
  showCompanions: false,
  allowGpx: false,
};

/** SHA-256 (hex) des Klartext-Tokens; nur dieser Wert wird gespeichert und gesucht. */
export function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

/** Neuer Token (Klartext nur fuer die einmalige Anzeige) und sein Hash. */
export function generateShareToken(): { token: string; hash: string } {
  const token = randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
  return { token, hash: hashShareToken(token) };
}

/** Formal gueltiger Token (spart DB-Abfragen fuer offensichtlichen Unsinn). */
export function isWellFormedShareToken(token: unknown): token is string {
  return typeof token === "string" && TOKEN_RE.test(token);
}

export interface ResolvedShareLink {
  id: string;
  kind: ShareLinkKind;
  /** Gesetzt bei `kind = tour`. */
  tourId: string | null;
  /** Gesetzt bei `kind = list`. */
  listId: string | null;
  createdBy: string;
  expiresAt: Date | null;
  options: ShareLinkOptions;
}

/** Ist der Link (laut Zeile) gerade gueltig? */
export function isShareLinkActive(link: { revokedAt: Date | null; expiresAt: Date | null }, now: Date = new Date()): boolean {
  if (link.revokedAt) return false;
  if (link.expiresAt && link.expiresAt.getTime() <= now.getTime()) return false;
  return true;
}

/** Token aufloesen: Ziel und Optionen, oder `null` (unbekannt, abgelaufen, widerrufen, kaputt). */
export async function resolveLink(token: unknown, now: Date = new Date()): Promise<ResolvedShareLink | null> {
  if (!isWellFormedShareToken(token)) return null;
  const [row] = await db.select().from(shareLinks).where(eq(shareLinks.tokenHash, hashShareToken(token))).limit(1);
  if (!row || !isShareLinkActive(row, now)) return null;
  return {
    id: row.id,
    kind: row.kind,
    tourId: row.tourId,
    listId: row.listId,
    createdBy: row.createdBy,
    expiresAt: row.expiresAt,
    options: {
      showNotes: row.showNotes,
      showPhotos: row.showPhotos,
      showCompanions: row.showCompanions,
      allowGpx: row.allowGpx,
    },
  };
}
