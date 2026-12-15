/**
 * Geheime Freigabe-Links verwalten (anlegen, widerrufen, auflisten). Aufloesen eines Tokens:
 * `resolveLink` in `lib/share-links.ts`. Anlegen nur der Besitzer des Ziels, widerrufen und
 * auflisten nur der Ersteller.
 */
import "server-only";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import { canRevokeShareLink, listOwnedBy, tourOwnedBy } from "../../authz";
import { DEFAULT_SHARE_LINK_OPTIONS, generateShareToken, isShareLinkActive, type ShareLinkOptions } from "../../share-links";
import type { ShareLinkKind } from "../../types";
import { db } from "../index";
import { shareLinks, tourLists, tours } from "../schema";
import { isUuid, type ShareTarget } from "./shares";

export const MAX_ACTIVE_LINKS_PER_TARGET = 20;

export interface ShareLinkView {
  id: string;
  kind: ShareLinkKind;
  tourId: string | null;
  listId: string | null;
  /** Titel der Tour bzw. Name der Liste. */
  targetTitle: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
  active: boolean;
  options: ShareLinkOptions;
}

export interface CreateLinkInput extends Partial<ShareLinkOptions> {
  /** Ablaufzeitpunkt; null/undefined = unbegrenzt. */
  expiresAt?: Date | null;
}

export type CreateLinkResult =
  | { ok: true; link: ShareLinkView; /** Klartext-Token, nur jetzt verfuegbar. */ token: string }
  | { ok: false; error: "not_found" | "invalid_expiry" | "too_many" };

const viewColumns = {
  id: shareLinks.id,
  kind: shareLinks.kind,
  tourId: shareLinks.tourId,
  listId: shareLinks.listId,
  targetTitle: sql<string>`coalesce(${tours.title}, ${tourLists.name}, '')`,
  createdAt: shareLinks.createdAt,
  expiresAt: shareLinks.expiresAt,
  revokedAt: shareLinks.revokedAt,
  showNotes: shareLinks.showNotes,
  showPhotos: shareLinks.showPhotos,
  showCompanions: shareLinks.showCompanions,
  allowGpx: shareLinks.allowGpx,
};

interface ViewRow extends ShareLinkOptions {
  id: string;
  kind: ShareLinkKind;
  tourId: string | null;
  listId: string | null;
  targetTitle: string;
  createdAt: Date;
  expiresAt: Date | null;
  revokedAt: Date | null;
}

function toView(r: ViewRow, now = new Date()): ShareLinkView {
  return {
    id: r.id,
    kind: r.kind,
    tourId: r.tourId,
    listId: r.listId,
    targetTitle: r.targetTitle,
    createdAt: r.createdAt,
    expiresAt: r.expiresAt,
    revokedAt: r.revokedAt,
    active: isShareLinkActive(r, now),
    options: { showNotes: r.showNotes, showPhotos: r.showPhotos, showCompanions: r.showCompanions, allowGpx: r.allowGpx },
  };
}

const activeNow = () => and(isNull(shareLinks.revokedAt), or(isNull(shareLinks.expiresAt), gt(shareLinks.expiresAt, sql`now()`)));

/** Neuen Link fuer eine eigene Tour/Liste anlegen. Der Klartext-Token steht nur im Ergebnis. */
export async function createLink(ownerId: string, target: ShareTarget, input: CreateLinkInput = {}): Promise<CreateLinkResult> {
  if (!isUuid(target.id)) return { ok: false, error: "not_found" };
  if (input.expiresAt && (Number.isNaN(input.expiresAt.getTime()) || input.expiresAt.getTime() <= Date.now())) {
    return { ok: false, error: "invalid_expiry" };
  }
  return db.transaction(async (tx) => {
    const owned =
      target.kind === "tour"
        ? await tx.select({ id: tours.id }).from(tours).where(and(eq(tours.id, target.id), tourOwnedBy(ownerId))).for("no key update").limit(1)
        : await tx
            .select({ id: tourLists.id })
            .from(tourLists)
            .where(and(eq(tourLists.id, target.id), listOwnedBy(ownerId)))
            .for("no key update")
            .limit(1);
    if (!owned.length) return { ok: false, error: "not_found" } as const;
    const targetCol = target.kind === "tour" ? shareLinks.tourId : shareLinks.listId;
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(shareLinks)
      .where(and(eq(targetCol, target.id), activeNow()));
    if (n >= MAX_ACTIVE_LINKS_PER_TARGET) return { ok: false, error: "too_many" } as const;

    const { token, hash } = generateShareToken();
    const opts = { ...DEFAULT_SHARE_LINK_OPTIONS };
    for (const k of Object.keys(opts) as (keyof ShareLinkOptions)[]) if (typeof input[k] === "boolean") opts[k] = input[k];
    const [row] = await tx
      .insert(shareLinks)
      .values({
        kind: target.kind,
        tourId: target.kind === "tour" ? target.id : null,
        listId: target.kind === "list" ? target.id : null,
        tokenHash: hash,
        createdBy: ownerId,
        expiresAt: input.expiresAt ?? null,
        ...opts,
      })
      .returning();
    const [view] = await tx
      .select(viewColumns)
      .from(shareLinks)
      .leftJoin(tours, eq(tours.id, shareLinks.tourId))
      .leftJoin(tourLists, eq(tourLists.id, shareLinks.listId))
      .where(eq(shareLinks.id, row!.id));
    return { ok: true, link: toView(view!), token } as const;
  });
}

/** Link widerrufen (nur Ersteller). Bereits widerrufene Links bleiben unveraendert (true). */
export async function revokeLink(userId: string, linkId: string): Promise<boolean> {
  if (!isUuid(linkId)) return false;
  const [link] = await db.select({ createdBy: shareLinks.createdBy, revokedAt: shareLinks.revokedAt }).from(shareLinks).where(eq(shareLinks.id, linkId)).limit(1);
  if (!link || !canRevokeShareLink(userId, link)) return false;
  if (link.revokedAt) return true;
  await db.update(shareLinks).set({ revokedAt: new Date() }).where(and(eq(shareLinks.id, linkId), isNull(shareLinks.revokedAt)));
  return true;
}

/** Links des Nutzers (Einstellungen), neueste zuerst; standardmaessig nur aktive. */
export async function listLinksForUser(userId: string, opts: { includeInactive?: boolean } = {}): Promise<ShareLinkView[]> {
  const rows = await db
    .select(viewColumns)
    .from(shareLinks)
    .leftJoin(tours, eq(tours.id, shareLinks.tourId))
    .leftJoin(tourLists, eq(tourLists.id, shareLinks.listId))
    .where(and(eq(shareLinks.createdBy, userId), opts.includeInactive ? undefined : activeNow()))
    .orderBy(desc(shareLinks.createdAt))
    .limit(500);
  return rows.map((r) => toView(r));
}

/** Links einer eigenen Tour/Liste (Teilen-Dialog); standardmaessig nur aktive. */
export async function listLinksForTarget(userId: string, target: ShareTarget, opts: { includeInactive?: boolean } = {}): Promise<ShareLinkView[]> {
  if (!isUuid(target.id)) return [];
  const targetCol = target.kind === "tour" ? shareLinks.tourId : shareLinks.listId;
  const rows = await db
    .select(viewColumns)
    .from(shareLinks)
    .leftJoin(tours, eq(tours.id, shareLinks.tourId))
    .leftJoin(tourLists, eq(tourLists.id, shareLinks.listId))
    .where(and(eq(targetCol, target.id), eq(shareLinks.createdBy, userId), opts.includeInactive ? undefined : activeNow()))
    .orderBy(desc(shareLinks.createdAt));
  return rows.map((r) => toView(r));
}
