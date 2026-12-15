/**
 * Huetten einer Tour (`tour_huts`) und die daraus entstehenden Besuche (`hut_visits`).
 * Besuche entstehen nur, wenn der Nutzer sie im Tourformular bestaetigt hat (`createVisit`);
 * `syncTourHuts` laeuft innerhalb der Transaktion von `saveTourWithRelations`.
 */
import "server-only";
import { and, asc, eq } from "drizzle-orm";
import { tourReadableBy } from "../../authz";
import { suggestSeason } from "../../hut-utils";
import { getCatalogHut } from "../../huts";
import type { HutRef, HutStayKind } from "../../types";
import { db } from "../index";
import { hutVisits, tourHuts, tours } from "../schema";
import { lockCustomHutRefs, resolveHutNames } from "./huts";

type Tx = Pick<typeof db, "select" | "insert" | "update" | "delete">;

export interface TourHutWrite {
  hutRef: HutRef;
  kind: HutStayKind;
  /** Tag des Besuchs (Standard: Tourdatum). */
  date: string | null;
  nights: number;
  /** Besuch im Huettenbuch eintragen (bestaetigt im Formular). */
  createVisit: boolean;
}

/** Besuchsdaten einer Tour-Huette: Einkehr = 0 Naechte, Uebernachtung mindestens 1. */
export function visitNights(kind: HutStayKind, nights: number | null | undefined): number {
  return kind === "stop" ? 0 : Math.max(1, Math.round(nights ?? 1));
}

/**
 * Huetten der Tour ersetzen und Besuche abgleichen: bestaetigte Huetten bekommen genau einen eigenen
 * Besuch je Huette und Datum (vorhandene werden aktualisiert, Bewertung/Notizen bleiben); an der Tour
 * haengende Besuche, die nicht mehr gewuenscht sind, werden geloescht, sofern ohne Notiz/Bewertung,
 * sonst nur von der Tour geloest.
 */
export async function syncTourHuts(
  tx: Tx,
  userId: string,
  tourId: string,
  ctx: { type: string; date: string | null },
  huts: readonly TourHutWrite[],
): Promise<void> {
  const seen = new Set<string>();
  const wanted = huts.filter((h) => {
    const key = `${h.hutRef}|${h.date ?? ""}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  await tx.delete(tourHuts).where(eq(tourHuts.tourId, tourId));
  if (wanted.length) {
    await tx.insert(tourHuts).values(wanted.map((h, i) => ({ tourId, hutRef: h.hutRef, kind: h.kind, sortOrder: i })));
  }

  const existing = await tx
    .select()
    .from(hutVisits)
    .where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)));
  const used = new Set<string>();
  // Eigene Huetten gegen paralleles Loeschen sperren (deleteCustomHut)
  await lockCustomHutRefs(tx, wanted.filter((x) => x.createVisit).map((x) => x.hutRef));
  for (const h of wanted.filter((x) => x.createVisit)) {
    const date = h.date ?? ctx.date;
    const match =
      existing.find((v) => !used.has(v.id) && v.hutRef === h.hutRef && (v.date ?? null) === date) ??
      existing.find((v) => !used.has(v.id) && v.hutRef === h.hutRef);
    const nights = visitNights(h.kind, h.nights);
    if (match) {
      used.add(match.id);
      await tx
        .update(hutVisits)
        .set({
          date,
          kind: h.kind,
          nights,
          season: match.season ?? suggestSeason(date, ctx.type),
          winterraum: h.kind === "overnight" ? match.winterraum : false,
        })
        .where(eq(hutVisits.id, match.id));
    } else {
      await tx.insert(hutVisits).values({
        userId,
        hutRef: h.hutRef,
        tourId,
        date,
        kind: h.kind,
        nights,
        season: suggestSeason(date, ctx.type),
      });
    }
  }
  for (const v of existing.filter((x) => !used.has(x.id))) {
    if (!v.notes && v.rating == null) await tx.delete(hutVisits).where(eq(hutVisits.id, v.id));
    else await tx.update(hutVisits).set({ tourId: null }).where(eq(hutVisits.id, v.id));
  }
}

export interface TourHutItem {
  hutRef: HutRef;
  kind: HutStayKind;
  name: string;
  ele: number | null;
}

/** Huetten einer Tour in Tourreihenfolge; leer, wenn die Tour fuer `viewerId` nicht sichtbar ist. */
export async function listTourHuts(viewerId: string, tourId: string): Promise<TourHutItem[]> {
  if (!/^[0-9a-f-]{36}$/i.test(tourId)) return [];
  const rows = await db
    .select({ hutRef: tourHuts.hutRef, kind: tourHuts.kind })
    .from(tourHuts)
    .innerJoin(tours, eq(tours.id, tourHuts.tourId))
    .where(and(eq(tourHuts.tourId, tourId), tourReadableBy(viewerId)))
    .orderBy(asc(tourHuts.sortOrder));
  if (!rows.length) return [];
  const names = await resolveHutNames(rows.map((r) => r.hutRef));
  return rows.map((r) => ({
    hutRef: r.hutRef,
    kind: r.kind,
    name: names.get(r.hutRef) ?? r.hutRef,
    ele: getCatalogHut(r.hutRef)?.ele ?? null,
  }));
}

export interface TourHutDraftRow extends TourHutItem {
  date: string | null;
  nights: number;
  createVisit: boolean;
}

/** Startwerte fuer das Tourformular: Huetten mit Datum/Naechten aus vorhandenen eigenen Besuchen. */
export async function listTourHutDrafts(userId: string, tourId: string): Promise<TourHutDraftRow[]> {
  const items = await listTourHuts(userId, tourId);
  if (!items.length) return [];
  const visits = await db
    .select()
    .from(hutVisits)
    .where(and(eq(hutVisits.tourId, tourId), eq(hutVisits.userId, userId)))
    .orderBy(asc(hutVisits.createdAt));
  const used = new Set<string>();
  return items.map((i) => {
    const v = visits.find((x) => !used.has(x.id) && x.hutRef === i.hutRef);
    if (v) used.add(v.id);
    return { ...i, date: v?.date ?? null, nights: v ? v.nights : i.kind === "overnight" ? 1 : 0, createVisit: Boolean(v) };
  });
}
