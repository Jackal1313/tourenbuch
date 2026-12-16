"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { fail, ok, type ActionState } from "@/lib/action-state";
import { berlinDate, addDays, berlinLocalToDate, isIsoDate } from "@/lib/dates";
import { appUrl } from "@/lib/env";
import { createLink, listLinksForTarget, revokeLink, type ShareLinkView } from "@/lib/db/repos/share-links";
import { MAX_USER_ID_LENGTH, getShareState, saveShareState, type ShareState, type ShareTarget } from "@/lib/db/repos/shares";
import { requireUser } from "@/lib/session";
import { TOUR_VISIBILITIES } from "@/lib/types";

const targetSchema = z.object({ kind: z.enum(["tour", "list"]), id: z.uuid() });

function revalidateTarget(t: ShareTarget) {
  revalidatePath(t.kind === "tour" ? `/tours/${t.id}` : `/lists/${t.id}`);
  revalidatePath(t.kind === "tour" ? "/tours" : "/lists");
}

/** Zustand fuer den Teilen-Dialog (nur Besitzer). */
export async function getShareStateAction(target: unknown): Promise<{ ok: true; state: ShareState } | { ok: false; message: string }> {
  const user = await requireUser();
  const t = targetSchema.safeParse(target);
  if (!t.success) return { ok: false, message: "Ungültige Anfrage." };
  const state = await getShareState(user.id, t.data);
  if (!state) return { ok: false, message: "Nicht gefunden oder du darfst das nicht teilen." };
  return { ok: true, state };
}

const saveSchema = z.object({
  target: targetSchema,
  visibility: z.enum(TOUR_VISIBILITIES),
  userIds: z.array(z.string().trim().min(1).max(MAX_USER_ID_LENGTH)).max(200),
});

/** Sichtbarkeit und einzelne Nutzer einer eigenen Tour/Liste speichern (lesender Zugriff). */
export async function saveShareAction(input: unknown): Promise<ActionState> {
  const user = await requireUser();
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return fail("Ungültige Anfrage.");
  const { target, visibility, userIds } = parsed.data;
  // Sichtbarkeit und Nutzer in einer Transaktion; unbekannte Nutzer-IDs werden im Repo ignoriert
  if (!(await saveShareState(user.id, target, visibility, userIds))) return fail("Nicht gefunden oder du darfst das nicht teilen.");
  revalidateTarget(target);
  return ok("Freigabe gespeichert.");
}

// ---------------------------------------------------------------------------
// Geheime Links ("Geheimer Link" im Teilen-Dialog)
// ---------------------------------------------------------------------------

/** Link fuer die Anzeige im Dialog (nur serialisierbare Werte, nie der Token). */
export interface ShareLinkDto {
  id: string;
  createdOn: string;
  /** Letzter gueltiger Tag (Berliner Datum, YYYY-MM-DD) oder null = unbegrenzt. */
  expiresOn: string | null;
  active: boolean;
  revoked: boolean;
  showNotes: boolean;
  showPhotos: boolean;
  showCompanions: boolean;
  allowGpx: boolean;
}

function toDto(l: ShareLinkView): ShareLinkDto {
  return {
    id: l.id,
    createdOn: berlinDate(l.createdAt),
    expiresOn: l.expiresAt ? berlinDate(new Date(l.expiresAt.getTime() - 1)) : null,
    active: l.active,
    revoked: l.revokedAt != null,
    showNotes: l.options.showNotes,
    showPhotos: l.options.showPhotos,
    showCompanions: l.options.showCompanions,
    allowGpx: l.options.allowGpx,
  };
}

/** Links einer eigenen Tour/Liste (Teilen-Dialog), neueste zuerst, auch abgelaufene und widerrufene. */
export async function listShareLinksAction(target: unknown): Promise<{ ok: true; links: ShareLinkDto[] } | { ok: false; message: string }> {
  const user = await requireUser();
  const t = targetSchema.safeParse(target);
  if (!t.success) return { ok: false, message: "Ungültige Anfrage." };
  const links = await listLinksForTarget(user.id, t.data, { includeInactive: true });
  return { ok: true, links: links.slice(0, 50).map(toDto) };
}

const createLinkSchema = z.object({
  target: targetSchema,
  showNotes: z.boolean(),
  showPhotos: z.boolean(),
  showCompanions: z.boolean(),
  allowGpx: z.boolean(),
  /** Letzter gueltiger Tag (YYYY-MM-DD) oder leer = unbegrenzt. */
  expiresOn: z.string().max(10).optional().nullable(),
});

export type CreateShareLinkResult =
  | { ok: true; /** Klartext-Adresse, nur jetzt verfuegbar. */ url: string; link: ShareLinkDto }
  | { ok: false; message: string };

/** Geheimen Link fuer eine eigene Tour/Liste anlegen. Die Adresse wird nur in dieser Antwort geliefert. */
export async function createShareLinkAction(input: unknown): Promise<CreateShareLinkResult> {
  const user = await requireUser();
  const parsed = createLinkSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "Ungültige Anfrage." };
  const { target, expiresOn, ...opts } = parsed.data;
  let expiresAt: Date | null = null;
  if (expiresOn) {
    if (!isIsoDate(expiresOn)) return { ok: false, message: "Bitte ein gültiges Datum eingeben (TT.MM.JJJJ)." };
    // gueltig bis einschliesslich dieses Tages (Berliner Zeit)
    expiresAt = new Date(berlinLocalToDate(addDays(expiresOn, 1), "00:00").getTime() - 1);
  }
  // Besitzpruefung (nur Besitzer, `canManageShares`) passiert in `createLink` per SQL (`tourOwnedBy`/`listOwnedBy`)
  const res = await createLink(user.id, target, { ...opts, expiresAt });
  if (!res.ok) {
    const message =
      res.error === "invalid_expiry"
        ? "Das Ablaufdatum muss in der Zukunft liegen."
        : res.error === "too_many"
          ? "Es gibt schon zu viele aktive Links. Widerrufe zuerst einen."
          : "Nicht gefunden oder du darfst das nicht teilen.";
    return { ok: false, message };
  }
  revalidatePath("/settings");
  return { ok: true, url: appUrl(`/s/${res.token}`), link: toDto(res.link) };
}

/** Eigenen Link widerrufen (sofort wirksam). */
export async function revokeShareLinkAction(linkId: unknown): Promise<{ ok: boolean; message?: string }> {
  const user = await requireUser();
  const id = z.uuid().safeParse(linkId);
  if (!id.success) return { ok: false, message: "Ungültige Anfrage." };
  const done = await revokeLink(user.id, id.data);
  if (!done) return { ok: false, message: "Link nicht gefunden." };
  revalidatePath("/settings");
  return { ok: true };
}
