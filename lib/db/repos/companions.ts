/**
 * Begleitung an Touren (`tour_companions`) und Huettenbesuchen (`hut_visit_companions`).
 * - Tour: lesen darf, wer die Tour lesen darf; aendern nur der Besitzer; eine eingetragene Person
 *   (App-Nutzer) darf sich selbst entfernen (`canRemoveSelfAsCompanion`). App-Nutzer-Begleitung gibt
 *   Lesezugriff auf die Tour (siehe `tourReadableBy`).
 * - Huettenbesuch: strikt privat, nur der Besitzer des Besuchs liest und aendert; gibt keinen Zugriff.
 */
import "server-only";
import { and, asc, desc, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { tourOwnedBy, tourReadableBy } from "../../authz";
import { normalizeCompanions, type CompanionInput } from "../../companions";
import { db } from "../index";
import { hutVisitCompanions, hutVisits, tourCompanions, tours, users } from "../schema";
import { filterExistingUserIds, isUuid } from "./shares";
import { publicUserNameSql } from "./users";

export type { CompanionInput };
type Tx = Pick<typeof db, "select" | "insert" | "delete">;

export interface CompanionView {
  id: string;
  /** Gesetzt bei App-Nutzern. */
  userId: string | null;
  /** Anzeigename (App-Nutzer ohne E-Mail) bzw. Freitext. */
  name: string;
}

async function cleanInput(tx: Pick<typeof db, "select">, ownerId: string, input: readonly CompanionInput[]): Promise<CompanionInput[]> {
  const normalized = normalizeCompanions(input, ownerId);
  const known = new Set(
    await filterExistingUserIds(
      tx,
      ownerId,
      normalized.flatMap((c) => (c.userId ? [c.userId] : [])),
    ),
  );
  return normalized.filter((c) => !c.userId || known.has(c.userId));
}

function toRows(input: readonly CompanionInput[]) {
  return input.map((c) => (c.userId ? { userId: c.userId, name: null } : { userId: null, name: c.name! }));
}

// ---------------------------------------------------------------------------
// Tour
// ---------------------------------------------------------------------------

/** Begleitung einer eigenen Tour in einer Transaktion ersetzen (Besitzpruefung macht der Aufrufer). */
export async function replaceTourCompanionsTx(tx: Tx, ownerId: string, tourId: string, input: readonly CompanionInput[]): Promise<void> {
  const clean = await cleanInput(tx, ownerId, input);
  await tx.delete(tourCompanions).where(eq(tourCompanions.tourId, tourId));
  if (clean.length) await tx.insert(tourCompanions).values(toRows(clean).map((r) => ({ ...r, tourId })));
}

/** Begleitung einer eigenen Tour ersetzen. false = nicht gefunden/nicht Besitzer. */
export async function setTourCompanions(ownerId: string, tourId: string, input: readonly CompanionInput[]): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  return db.transaction(async (tx) => {
    const [t] = await tx
      .select({ id: tours.id })
      .from(tours)
      .where(and(eq(tours.id, tourId), tourOwnedBy(ownerId)))
      .for("no key update")
      .limit(1);
    if (!t) return false;
    await replaceTourCompanionsTx(tx, ownerId, tourId, input);
    return true;
  });
}

/** Begleitung einer fuer `viewerId` lesbaren Tour (App-Nutzer zuerst, dann Namen); leer sonst. */
export async function listTourCompanions(viewerId: string, tourId: string): Promise<CompanionView[]> {
  if (!isUuid(tourId)) return [];
  const rows = await db
    .select({
      id: tourCompanions.id,
      userId: tourCompanions.userId,
      name: sql<string>`coalesce(${tourCompanions.name}, ${publicUserNameSql})`,
    })
    .from(tourCompanions)
    .innerJoin(tours, eq(tours.id, tourCompanions.tourId))
    .leftJoin(users, eq(users.id, tourCompanions.userId))
    .where(and(eq(tourCompanions.tourId, tourId), tourReadableBy(viewerId)))
    .orderBy(sql`${tourCompanions.userId} is null`, asc(tourCompanions.createdAt), asc(tourCompanions.id));
  return rows;
}

/** Begleitung mehrerer Touren (z. B. Export); nur Touren, die fuer `viewerId` lesbar sind. */
export async function listCompanionsForTours(viewerId: string, tourIds: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>();
  if (!tourIds.length) return out;
  const rows = await db
    .select({ tourId: tourCompanions.tourId, name: sql<string>`coalesce(${tourCompanions.name}, ${publicUserNameSql})` })
    .from(tourCompanions)
    .innerJoin(tours, eq(tours.id, tourCompanions.tourId))
    .leftJoin(users, eq(users.id, tourCompanions.userId))
    .where(and(inArray(tourCompanions.tourId, [...tourIds]), tourReadableBy(viewerId)))
    .orderBy(sql`${tourCompanions.userId} is null`, asc(tourCompanions.createdAt), asc(tourCompanions.id));
  for (const r of rows) out.set(r.tourId, [...(out.get(r.tourId) ?? []), r.name]);
  return out;
}

/** Sich selbst als Begleitung einer (fremden) Tour austragen. Danach ggf. kein Lesezugriff mehr. */
export async function removeSelfAsCompanion(userId: string, tourId: string): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  const rows = await db
    .delete(tourCompanions)
    .where(and(eq(tourCompanions.tourId, tourId), eq(tourCompanions.userId, userId)))
    .returning({ id: tourCompanions.id });
  return rows.length > 0;
}

// ---------------------------------------------------------------------------
// Huettenbesuch (strikt privat)
// ---------------------------------------------------------------------------

/** Begleitung eines eigenen Huettenbesuchs ersetzen. false = nicht gefunden/nicht eigener Besuch. */
export async function setHutVisitCompanions(userId: string, visitId: string, input: readonly CompanionInput[]): Promise<boolean> {
  if (!isUuid(visitId)) return false;
  return db.transaction(async (tx) => {
    const [v] = await tx
      .select({ id: hutVisits.id })
      .from(hutVisits)
      .where(and(eq(hutVisits.id, visitId), eq(hutVisits.userId, userId)))
      .for("no key update")
      .limit(1);
    if (!v) return false;
    const clean = await cleanInput(tx, userId, input);
    await tx.delete(hutVisitCompanions).where(eq(hutVisitCompanions.visitId, visitId));
    if (clean.length) await tx.insert(hutVisitCompanions).values(toRows(clean).map((r) => ({ ...r, visitId })));
    return true;
  });
}

/** Begleitung eigener Huettenbesuche (je Besuch); fremde Besuche liefern nichts. */
export async function listHutVisitCompanions(userId: string, visitIds: readonly string[]): Promise<Map<string, CompanionView[]>> {
  const out = new Map<string, CompanionView[]>();
  const ids = visitIds.filter(isUuid);
  if (!ids.length) return out;
  const rows = await db
    .select({
      visitId: hutVisitCompanions.visitId,
      id: hutVisitCompanions.id,
      userId: hutVisitCompanions.userId,
      name: sql<string>`coalesce(${hutVisitCompanions.name}, ${publicUserNameSql})`,
    })
    .from(hutVisitCompanions)
    .innerJoin(hutVisits, eq(hutVisits.id, hutVisitCompanions.visitId))
    .leftJoin(users, eq(users.id, hutVisitCompanions.userId))
    .where(and(inArray(hutVisitCompanions.visitId, ids), eq(hutVisits.userId, userId)))
    .orderBy(sql`${hutVisitCompanions.userId} is null`, asc(hutVisitCompanions.createdAt), asc(hutVisitCompanions.id));
  for (const { visitId, ...c } of rows) out.set(visitId, [...(out.get(visitId) ?? []), c]);
  return out;
}

// ---------------------------------------------------------------------------
// Freitext-Name -> App-Nutzer
// ---------------------------------------------------------------------------

/**
 * Alle Freitext-Eintraege `name` (ohne Gross-/Kleinschreibung) in eigenen Touren und eigenen
 * Huettenbesuchen durch den App-Nutzer `targetUserId` ersetzen. Ist der Nutzer schon eingetragen,
 * entfaellt nur der Freitext-Eintrag. null = Zielnutzer ungueltig, sonst Anzahl umgestellter Eintraege.
 */
export async function linkCompanionName(ownerId: string, name: string, targetUserId: string): Promise<number | null> {
  const key = name.trim().toLocaleLowerCase("de");
  if (!key) return null;
  return db.transaction(async (tx) => {
    if (!(await filterExistingUserIds(tx, ownerId, [targetUserId])).length) return null;
    const match = (n: unknown) => sql`lower(trim(${n})) = ${key}`;
    let total = 0;

    // Tour
    const tourScope = sql`${tourCompanions.tourId} in (select ${tours.id} from ${tours} where ${tourOwnedBy(ownerId)})`;
    const tourDup = sql`${tourCompanions.name} is not null and ${match(tourCompanions.name)} and ${tourScope}`;
    // Freitext weg, wenn Nutzer schon dabei ist oder derselbe Name mehrfach an der Tour steht
    await tx.delete(tourCompanions).where(
      and(
        sql`${tourDup}`,
        sql`(exists (select 1 from ${tourCompanions} tc2 where tc2.tour_id = ${tourCompanions.tourId} and tc2.user_id = ${targetUserId})
          or exists (select 1 from ${tourCompanions} tc3 where tc3.tour_id = ${tourCompanions.tourId} and tc3.name is not null and lower(trim(tc3.name)) = ${key} and tc3.id < ${tourCompanions.id}))`,
      ),
    );
    total += (await tx.update(tourCompanions).set({ userId: targetUserId, name: null }).where(sql`${tourDup}`).returning({ id: tourCompanions.id })).length;

    // Huettenbesuch
    const visitScope = sql`${hutVisitCompanions.visitId} in (select ${hutVisits.id} from ${hutVisits} where ${hutVisits.userId} = ${ownerId})`;
    const visitDup = sql`${hutVisitCompanions.name} is not null and ${match(hutVisitCompanions.name)} and ${visitScope}`;
    await tx.delete(hutVisitCompanions).where(
      and(
        sql`${visitDup}`,
        sql`(exists (select 1 from ${hutVisitCompanions} vc2 where vc2.visit_id = ${hutVisitCompanions.visitId} and vc2.user_id = ${targetUserId})
          or exists (select 1 from ${hutVisitCompanions} vc3 where vc3.visit_id = ${hutVisitCompanions.visitId} and vc3.name is not null and lower(trim(vc3.name)) = ${key} and vc3.id < ${hutVisitCompanions.id}))`,
      ),
    );
    total += (
      await tx.update(hutVisitCompanions).set({ userId: targetUserId, name: null }).where(sql`${visitDup}`).returning({ id: hutVisitCompanions.id })
    ).length;

    return total;
  });
}

// ---------------------------------------------------------------------------
// Vorschlaege
// ---------------------------------------------------------------------------

/**
 * Freitext-Namen, die `userId` frueher als Begleitung eingetragen hat (eigene Touren und eigene
 * Huettenbesuche), haeufigste und zuletzt genutzte zuerst; optional nach Anfang/Teilwort gefiltert.
 */
export async function suggestCompanionNames(userId: string, query = "", limit = 20): Promise<string[]> {
  const q = query.trim().toLocaleLowerCase("de").slice(0, 80);
  const [fromTours, fromVisits] = await Promise.all([
    db
      .select({ name: tourCompanions.name, at: tourCompanions.createdAt })
      .from(tourCompanions)
      .innerJoin(tours, eq(tours.id, tourCompanions.tourId))
      .where(and(tourOwnedBy(userId), isNotNull(tourCompanions.name)))
      .orderBy(desc(tourCompanions.createdAt))
      .limit(2000),
    db
      .select({ name: hutVisitCompanions.name, at: hutVisitCompanions.createdAt })
      .from(hutVisitCompanions)
      .innerJoin(hutVisits, eq(hutVisits.id, hutVisitCompanions.visitId))
      .where(and(eq(hutVisits.userId, userId), isNotNull(hutVisitCompanions.name)))
      .orderBy(desc(hutVisitCompanions.createdAt))
      .limit(2000),
  ]);
  const stats = new Map<string, { name: string; count: number; last: number }>();
  for (const r of [...fromTours, ...fromVisits]) {
    if (!r.name) continue;
    const key = r.name.toLocaleLowerCase("de");
    if (q && !key.includes(q)) continue;
    const s = stats.get(key) ?? { name: r.name, count: 0, last: 0 };
    s.count++;
    const t = r.at.getTime();
    if (t > s.last) {
      s.last = t;
      s.name = r.name;
    }
    stats.set(key, s);
  }
  return [...stats.values()]
    .sort((a, b) => b.count - a.count || b.last - a.last || a.name.localeCompare(b.name, "de"))
    .slice(0, Math.max(1, Math.min(limit, 100)))
    .map((s) => s.name);
}
