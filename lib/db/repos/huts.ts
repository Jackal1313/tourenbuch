/**
 * Huetten-Repository: Katalog (Datei) + eigene Eintraege (`huts_custom`) + Korrekturen (`hut_overrides`)
 * sowie Huettenbesuche (`hut_visits`, privat). Regeln: `lib/authz.ts`. Jede Besuchsfunktion nimmt die
 * `userId` des Anfragenden; Seiten und Actions greifen nicht direkt auf die Tabellen zu.
 */
import "server-only";
import { and, asc, desc, eq, ilike, inArray, sql } from "drizzle-orm";
import { canEditCustomHut, canEditHutVisit, tourReadableBy } from "../../authz";
import { computeHutBookStats, type HutBookStats, type VisitInput } from "../../hut-visits";
import { applyOverrides, isOverrideField, isSuggestField, parseOverrideValue, type HutView, type OverrideField } from "../../hut-utils";
import { allCatalogHuts, findCatalogHutsNearTrack, getCatalogHut, matchCatalogHutNames, searchCatalogHuts } from "../../huts";
import { matchHutNames } from "../../huts-merge";
import { buildIndex, nearTrack, type TrackPoint } from "../../osm-geo";
import type { CustomHutType, HutRef } from "../../types";
import { isHutRef } from "../../types";
import { db } from "../index";
import { listHutVisitCompanions } from "./companions";
import { hutComments, hutOverrides, hutPatches, hutSuggestions, hutsCustom, hutVisits, tours, users } from "../schema";

export type CustomHutRow = typeof hutsCustom.$inferSelect;
export type HutVisitRow = typeof hutVisits.$inferSelect;

const isUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

// ---------------------------------------------------------------------------
// Katalog + eigene Eintraege + Korrekturen
// ---------------------------------------------------------------------------

export function customToView(row: CustomHutRow): HutView {
  const v: HutView = {
    ref: `custom:${row.id}` as HutRef,
    src: "custom",
    customType: row.type,
    name: row.name,
    lat: row.lat,
    lon: row.lon,
    ele: row.ele,
    beds: null,
    selfCatering: row.type === "biwak" ? true : null,
    booking: "direct",
  };
  if (row.mountainRange) v.range = row.mountainRange;
  if (row.website) v.website = row.website;
  if (row.notes) v.notes = row.notes;
  return v;
}

/**
 * Wirksame Werte fuer `viewerId`: vom Admin uebernommene Katalogkorrekturen (`hut_patches`, fuer alle)
 * und darueber die eigenen Werte (`hut_overrides`, z. B. private Notiz). Huette -> Feld -> Wert.
 */
export async function loadOverrides(viewerId: string, refs?: readonly string[]): Promise<Map<string, Map<string, unknown>>> {
  const limited = refs ? [...refs] as HutRef[] : null;
  const empty = limited !== null && limited.length === 0;
  const [patches, rows] = empty
    ? [[], []]
    : await Promise.all([
        limited ? db.select().from(hutPatches).where(inArray(hutPatches.hutRef, limited)) : db.select().from(hutPatches),
        limited
          ? db.select().from(hutOverrides).where(and(eq(hutOverrides.userId, viewerId), inArray(hutOverrides.hutRef, limited)))
          : db.select().from(hutOverrides).where(eq(hutOverrides.userId, viewerId)),
      ]);
  const out = new Map<string, Map<string, unknown>>();
  for (const r of [...patches, ...rows]) {
    if (!isOverrideField(r.field)) continue;
    const m = out.get(r.hutRef) ?? new Map<string, unknown>();
    m.set(r.field, r.value);
    out.set(r.hutRef, m);
  }
  return out;
}

export async function listCustomHuts(): Promise<CustomHutRow[]> {
  return db.select().from(hutsCustom).orderBy(asc(hutsCustom.name));
}

export async function getCustomHut(id: string): Promise<CustomHutRow | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(hutsCustom).where(eq(hutsCustom.id, id)).limit(1);
  return row ?? null;
}

/** Katalog + eigene Eintraege, Korrekturen des Betrachters angewendet. */
export async function listHutViews(viewerId: string): Promise<HutView[]> {
  const [customs, overrides] = await Promise.all([listCustomHuts(), loadOverrides(viewerId)]);
  const views: HutView[] = allCatalogHuts().map((h) => {
    const o = overrides.get(h.ref);
    return o ? applyOverrides(h as HutView, o) : (h as HutView);
  });
  for (const c of customs) {
    const v = customToView(c);
    views.push(applyOverrides(v, overrides.get(v.ref)));
  }
  return views;
}

/** Eine Huette (Katalog oder eigener Eintrag) mit Korrekturen; null, wenn unbekannt. */
export async function getHutView(viewerId: string, ref: string): Promise<HutView | null> {
  if (!isHutRef(ref)) return null;
  let view: HutView | null = null;
  if (ref.startsWith("custom:")) {
    const row = await getCustomHut(ref.slice(7));
    if (row) view = customToView(row);
  } else {
    const h = getCatalogHut(ref);
    if (h) view = h as HutView;
  }
  if (!view) return null;
  const o = (await loadOverrides(viewerId, [ref])).get(ref);
  return applyOverrides(view, o);
}

export async function hutExists(ref: string): Promise<boolean> {
  if (!isHutRef(ref)) return false;
  if (ref.startsWith("custom:")) return Boolean(await getCustomHut(ref.slice(7)));
  return Boolean(getCatalogHut(ref));
}

/** Namen (mit Korrekturen) fuer Anzeigen in Listen; unbekannte Referenzen fehlen im Ergebnis. */
export async function resolveHutNames(viewerId: string, refs: readonly string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  const unique = [...new Set(refs)];
  const customIds = unique.filter((r) => r.startsWith("custom:") && isUuid(r.slice(7))).map((r) => r.slice(7));
  const [customRows, overrides] = await Promise.all([
    customIds.length ? db.select().from(hutsCustom).where(inArray(hutsCustom.id, customIds)) : Promise.resolve([] as CustomHutRow[]),
    loadOverrides(viewerId, unique),
  ]);
  for (const c of customRows) out.set(`custom:${c.id}`, c.name);
  for (const r of unique) {
    const h = getCatalogHut(r);
    if (h) out.set(r, h.name);
  }
  for (const [ref, o] of overrides) {
    const n = parseOverrideValue("name", o.get("name"));
    if (typeof n === "string" && out.has(ref)) out.set(ref, n);
  }
  return out;
}

/** Namenssuche ueber Katalog und eigene Eintraege (Autocomplete). */
export async function searchHutViews(viewerId: string, query: string, limit = 10): Promise<HutView[]> {
  const q = query.trim();
  if (!q) return [];
  const catalog = searchCatalogHuts(q, limit);
  const customs = await db
    .select()
    .from(hutsCustom)
    .where(ilike(hutsCustom.name, `%${escapeLike(q)}%`))
    .orderBy(asc(hutsCustom.name))
    .limit(limit);
  const views = [...customs.map(customToView), ...catalog.map((h) => h as HutView)].slice(0, limit);
  const overrides = await loadOverrides(viewerId, views.map((v) => v.ref));
  return views.map((v) => applyOverrides(v, overrides.get(v.ref)));
}

/** Eigene Eintraege <= `maxDistM` am Track, in Trackreihenfolge. */
export async function customHutViewsNearTrack(viewerId: string, points: TrackPoint[], maxDistM = 100): Promise<HutView[]> {
  const customs = (await listCustomHuts()).map(customToView);
  if (!customs.length || !points.length) return [];
  const hits = nearTrack(customs, buildIndex(customs), points, maxDistM).map((h) => h.item);
  const overrides = await loadOverrides(viewerId, hits.map((v) => v.ref));
  return hits.map((v) => applyOverrides(v, overrides.get(v.ref)));
}

/** Huetten <= `maxDistM` am Track: Katalog (in Trackreihenfolge) und eigene Eintraege. */
export async function suggestHutViewsNearTrack(viewerId: string, points: TrackPoint[], maxDistM = 100): Promise<HutView[]> {
  const catalog = findCatalogHutsNearTrack(points, maxDistM).map((h) => h as HutView);
  const overrides = await loadOverrides(viewerId, catalog.map((v) => v.ref));
  return [...catalog.map((v) => applyOverrides(v, overrides.get(v.ref))), ...(await customHutViewsNearTrack(viewerId, points, maxDistM))];
}

export interface ImportedHutMatch {
  /** Name laut Quelle. */
  name: string;
  /** Eindeutiger Treffer im Katalog oder bei den eigenen Eintraegen, sonst null. */
  hut: HutView | null;
}

/** Huettennamen aus einem URL-Import auf Katalog und eigene Eintraege abbilden (nur eindeutige Treffer). */
export async function matchImportedHutNames(_viewerId: string, names: string[]): Promise<ImportedHutMatch[]> {
  if (!names.length) return [];
  const catalog = matchCatalogHutNames(names);
  const customs = (await listCustomHuts()).map(customToView);
  const custom = customs.length ? matchHutNames(names, customs) : [];
  return catalog.map((m, i) => {
    const hit = (m.hut as HutView | null) ?? custom[i]?.hut ?? null;
    return { name: m.name, hut: hit };
  });
}

// ---------------------------------------------------------------------------
// Eigene Huetten
// ---------------------------------------------------------------------------

export interface CustomHutInput {
  name: string;
  lat: number;
  lon: number;
  ele: number | null;
  type: CustomHutType;
  mountainRange: string | null;
  website: string | null;
  notes: string | null;
}

export async function createCustomHut(userId: string, input: CustomHutInput): Promise<CustomHutRow> {
  const [row] = await db
    .insert(hutsCustom)
    .values({ ...input, createdBy: userId })
    .returning();
  return row!;
}

/** Aendern: Ersteller oder Admin. */
export async function updateCustomHut(user: { id: string; isAdmin?: boolean }, id: string, input: CustomHutInput): Promise<CustomHutRow | null> {
  const existing = await getCustomHut(id);
  if (!existing || !canEditCustomHut(user, existing)) return null;
  const [row] = await db.update(hutsCustom).set(input).where(eq(hutsCustom.id, id)).returning();
  return row ?? null;
}

export type DeleteCustomHutResult = "ok" | "not_found" | "forbidden" | "has_visits";

/** Loeschen: Ersteller oder Admin, nur wenn niemand Besuche dort eingetragen hat. */
export async function deleteCustomHut(user: { id: string; isAdmin?: boolean }, id: string): Promise<DeleteCustomHutResult> {
  if (!isUuid(id)) return "not_found";
  // In einer Transaktion mit Zeilensperre: ein parallel angelegter Besuch (sperrt per
  // `lockCustomHutRefs` FOR KEY SHARE) wartet bzw. wird hier gesehen -> kein Besuch ohne Huette.
  return db.transaction(async (tx) => {
    const [existing] = await tx.select().from(hutsCustom).where(eq(hutsCustom.id, id)).for("update");
    if (!existing) return "not_found" as const;
    if (!canEditCustomHut(user, existing)) return "forbidden" as const;
    const [{ n } = { n: 0 }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(hutVisits)
      .where(eq(hutVisits.hutRef, `custom:${id}`));
    if (n > 0) return "has_visits" as const;
    await tx.delete(hutOverrides).where(eq(hutOverrides.hutRef, `custom:${id}`));
    await tx.delete(hutPatches).where(eq(hutPatches.hutRef, `custom:${id}`));
    await tx.delete(hutSuggestions).where(eq(hutSuggestions.hutRef, `custom:${id}`));
    await tx.delete(hutComments).where(eq(hutComments.hutRef, `custom:${id}`));
    await tx.delete(hutsCustom).where(eq(hutsCustom.id, id));
    return "ok" as const;
  });
}

type LockTx = Pick<typeof db, "select">;

/**
 * Eigene Huetten der Referenzen FOR KEY SHARE sperren (innerhalb einer Transaktion, vor dem Anlegen
 * von Besuchen). Liefert die IDs, die noch existieren. Gegenstueck zu `deleteCustomHut`.
 */
export async function lockCustomHutRefs(tx: LockTx, refs: readonly string[]): Promise<Set<string>> {
  const ids = [...new Set(refs.filter((r) => r.startsWith("custom:")).map((r) => r.slice(7)).filter(isUuid))];
  if (!ids.length) return new Set();
  const rows = await tx.select({ id: hutsCustom.id }).from(hutsCustom).where(inArray(hutsCustom.id, ids)).for("key share");
  return new Set(rows.map((r) => r.id));
}

// ---------------------------------------------------------------------------
// Korrekturen
// ---------------------------------------------------------------------------

export interface OverrideRow {
  field: OverrideField;
  value: unknown;
  updatedAt: Date;
}

/** Eigene persoenliche Werte von `viewerId` an einer Huette (ohne globale Patches). */
export async function listOverridesForHut(viewerId: string, ref: string): Promise<OverrideRow[]> {
  const rows = await db
    .select({ field: hutOverrides.field, value: hutOverrides.value, updatedAt: hutOverrides.updatedAt })
    .from(hutOverrides)
    .where(and(eq(hutOverrides.userId, viewerId), eq(hutOverrides.hutRef, ref as HutRef)));
  return rows.filter((r) => isOverrideField(r.field)).map((r) => ({ field: r.field as OverrideField, value: r.value, updatedAt: r.updatedAt }));
}

/** Private Notiz von `viewerId` an einer Huette (null = keine). */
export async function getPrivateNote(viewerId: string, ref: string): Promise<string | null> {
  const [row] = await db
    .select({ value: hutOverrides.value })
    .from(hutOverrides)
    .where(and(eq(hutOverrides.userId, viewerId), eq(hutOverrides.hutRef, ref as HutRef), eq(hutOverrides.field, "notes")))
    .limit(1);
  return typeof row?.value === "string" ? row.value : null;
}

/** Eigene private Notiz setzen oder (leer) entfernen. Liefert false bei unbekannter Huette/zu langem Text. */
export async function setOverride(userId: string, ref: string, field: OverrideField, raw: unknown): Promise<boolean> {
  if (!(await hutExists(ref))) return false;
  const value = parseOverrideValue(field, raw);
  if (value === undefined) return false;
  if (value === null) {
    await db.delete(hutOverrides).where(and(eq(hutOverrides.userId, userId), eq(hutOverrides.hutRef, ref as HutRef), eq(hutOverrides.field, field)));
    return true;
  }
  await db
    .insert(hutOverrides)
    .values({ userId, hutRef: ref as HutRef, field, value })
    .onConflictDoUpdate({ target: [hutOverrides.userId, hutOverrides.hutRef, hutOverrides.field], set: { value, updatedAt: new Date() } });
  return true;
}

// ---------------------------------------------------------------------------
// Kommentare (fuer alle sichtbar)
// ---------------------------------------------------------------------------

export interface HutCommentView {
  id: string;
  userId: string;
  author: string;
  body: string;
  createdAt: Date;
}

export async function listComments(ref: string): Promise<HutCommentView[]> {
  const rows = await db
    .select({ id: hutComments.id, userId: hutComments.userId, dn: users.displayName, name: users.name, email: users.email, body: hutComments.body, createdAt: hutComments.createdAt })
    .from(hutComments)
    .innerJoin(users, eq(users.id, hutComments.userId))
    .where(eq(hutComments.hutRef, ref as HutRef))
    .orderBy(desc(hutComments.createdAt));
  return rows.map((r) => ({ id: r.id, userId: r.userId, author: r.dn?.trim() || r.name?.trim() || r.email.split("@")[0], body: r.body, createdAt: r.createdAt }));
}

export async function addComment(userId: string, ref: string, body: string): Promise<boolean> {
  const text = body.trim();
  if (!text || text.length > 2000 || !(await hutExists(ref))) return false;
  await db.insert(hutComments).values({ userId, hutRef: ref as HutRef, body: text });
  return true;
}

/** Eigenen Kommentar loeschen; Admins duerfen jeden loeschen. */
export async function deleteComment(user: { id: string; isAdmin: boolean }, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const [row] = await db.select().from(hutComments).where(eq(hutComments.id, id)).limit(1);
  if (!row || (row.userId !== user.id && !user.isAdmin)) return null;
  await db.delete(hutComments).where(eq(hutComments.id, id));
  return row.hutRef;
}

// ---------------------------------------------------------------------------
// Aenderungsvorschlaege
// ---------------------------------------------------------------------------

export type SuggestionRow = typeof hutSuggestions.$inferSelect;
export type SuggestResult = "ok" | "unknown_hut" | "invalid" | "unchanged" | "duplicate" | "limit";

const MAX_OPEN_SUGGESTIONS_PER_USER = 30;

/** Wirksamer Wert (Katalog + Patches, ohne eigene Werte) eines Feldes; fuer den Vergleich im Vorschlag. */
async function currentValue(ref: string, field: OverrideField): Promise<unknown> {
  const row = ref.startsWith("custom:") ? await getCustomHut(ref.slice(7)) : null;
  const base = row ? customToView(row) : ref.startsWith("custom:") ? null : getCatalogHut(ref);
  if (!base) return null;
  const patch = (await db.select().from(hutPatches).where(and(eq(hutPatches.hutRef, ref as HutRef), eq(hutPatches.field, field))).limit(1))[0];
  const v = patch ? patch.value : (base as unknown as Record<string, unknown>)[field];
  return v ?? null;
}

export async function createSuggestion(userId: string, ref: string, field: string, raw: unknown, reason: string | null): Promise<SuggestResult> {
  if (!isSuggestField(field) || !(await hutExists(ref))) return "unknown_hut";
  const value = parseOverrideValue(field, raw);
  if (value === undefined || value === null) return "invalid";
  const old = await currentValue(ref, field);
  if (old === value) return "unchanged";
  const mine = await db
    .select({ id: hutSuggestions.id, ref: hutSuggestions.hutRef, field: hutSuggestions.field })
    .from(hutSuggestions)
    .where(and(eq(hutSuggestions.userId, userId), eq(hutSuggestions.status, "open")));
  if (mine.some((r) => r.ref === ref && r.field === field)) return "duplicate";
  if (mine.length >= MAX_OPEN_SUGGESTIONS_PER_USER) return "limit";
  await db.insert(hutSuggestions).values({ userId, hutRef: ref as HutRef, field, value, oldValue: old, reason: reason?.trim().slice(0, 1000) || null });
  return "ok";
}

/** Eigene Vorschlaege an einer Huette (alle Status, neueste zuerst). */
export async function listOwnSuggestions(userId: string, ref: string): Promise<SuggestionRow[]> {
  return db
    .select()
    .from(hutSuggestions)
    .where(and(eq(hutSuggestions.userId, userId), eq(hutSuggestions.hutRef, ref as HutRef)))
    .orderBy(desc(hutSuggestions.createdAt))
    .limit(20);
}

export interface OpenSuggestion extends SuggestionRow {
  author: string;
  hutName: string;
}

export async function listOpenSuggestions(): Promise<OpenSuggestion[]> {
  const rows = await db
    .select({ s: hutSuggestions, dn: users.displayName, name: users.name, email: users.email })
    .from(hutSuggestions)
    .innerJoin(users, eq(users.id, hutSuggestions.userId))
    .where(eq(hutSuggestions.status, "open"))
    .orderBy(asc(hutSuggestions.createdAt));
  const names = await resolveHutNames("", rows.map((r) => r.s.hutRef));
  return rows.map((r) => ({ ...r.s, author: r.dn?.trim() || r.name?.trim() || r.email.split("@")[0], hutName: names.get(r.s.hutRef) ?? r.s.hutRef }));
}

export async function countOpenSuggestions(): Promise<number> {
  const [r] = await db.select({ n: sql<number>`count(*)::int` }).from(hutSuggestions).where(eq(hutSuggestions.status, "open"));
  return r?.n ?? 0;
}

/** Vorschlag uebernehmen: globalen Patch setzen (fuer alle sichtbar) und Status setzen. Liefert die Huette oder null. */
export async function acceptSuggestion(adminId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  return db.transaction(async (tx) => {
    const [s] = await tx.select().from(hutSuggestions).where(and(eq(hutSuggestions.id, id), eq(hutSuggestions.status, "open"))).limit(1);
    if (!s || !isSuggestField(s.field)) return null;
    await tx
      .insert(hutPatches)
      .values({ hutRef: s.hutRef, field: s.field, value: s.value })
      .onConflictDoUpdate({ target: [hutPatches.hutRef, hutPatches.field], set: { value: s.value, updatedAt: new Date() } });
    await tx.update(hutSuggestions).set({ status: "accepted", decidedBy: adminId, decidedAt: new Date() }).where(eq(hutSuggestions.id, id));
    return s.hutRef;
  });
}

export async function rejectSuggestion(adminId: string, id: string): Promise<string | null> {
  if (!isUuid(id)) return null;
  const [s] = await db
    .update(hutSuggestions)
    .set({ status: "rejected", decidedBy: adminId, decidedAt: new Date() })
    .where(and(eq(hutSuggestions.id, id), eq(hutSuggestions.status, "open")))
    .returning({ ref: hutSuggestions.hutRef });
  return s?.ref ?? null;
}

// ---------------------------------------------------------------------------
// Besuche
// ---------------------------------------------------------------------------

export interface HutVisitWithMeta extends HutVisitRow {
  tourTitle: string | null;
}

/** Eigene Besuche, neueste zuerst. */
export async function listOwnVisits(userId: string): Promise<HutVisitRow[]> {
  return db
    .select()
    .from(hutVisits)
    .where(eq(hutVisits.userId, userId))
    .orderBy(sql`${hutVisits.date} desc nulls last`, desc(hutVisits.createdAt));
}

/** Eigene Besuche von `viewerId` an einer Huette (Besuche sind strikt privat). */
export async function listVisitsForHut(viewerId: string, ref: string): Promise<HutVisitWithMeta[]> {
  const rows = await db
    .select({ visit: hutVisits, tourTitle: tours.title })
    .from(hutVisits)
    .leftJoin(tours, and(eq(tours.id, hutVisits.tourId), tourReadableBy(viewerId)))
    .where(and(eq(hutVisits.hutRef, ref as HutRef), eq(hutVisits.userId, viewerId)))
    .orderBy(sql`${hutVisits.date} desc nulls last`, desc(hutVisits.createdAt));
  // Join nur auf lesbare Touren: Titel einer inzwischen nicht mehr sichtbaren Tour bleibt verborgen
  return rows.map((r) => ({ ...r.visit, tourTitle: r.tourTitle }));
}

export async function getOwnVisit(userId: string, id: string): Promise<HutVisitRow | null> {
  if (!isUuid(id)) return null;
  const [row] = await db
    .select()
    .from(hutVisits)
    .where(and(eq(hutVisits.id, id), eq(hutVisits.userId, userId)))
    .limit(1);
  return row ?? null;
}

async function tourReadable(userId: string, tourId: string): Promise<boolean> {
  if (!isUuid(tourId)) return false;
  const [row] = await db
    .select({ id: tours.id })
    .from(tours)
    .where(and(eq(tours.id, tourId), tourReadableBy(userId)))
    .limit(1);
  return Boolean(row);
}

export type VisitWriteResult = { ok: true; visit: HutVisitRow } | { ok: false; error: "unknown_hut" | "tour_forbidden" | "not_found" };

export async function createVisit(userId: string, input: VisitInput): Promise<VisitWriteResult> {
  if (!(await hutExists(input.hutRef))) return { ok: false, error: "unknown_hut" };
  if (input.tourId && !(await tourReadable(userId, input.tourId))) return { ok: false, error: "tour_forbidden" };
  return db.transaction(async (tx) => {
    // Eigene Huette sperren, damit sie nicht parallel geloescht wird (deleteCustomHut)
    if (input.hutRef.startsWith("custom:") && !(await lockCustomHutRefs(tx, [input.hutRef])).size) {
      return { ok: false, error: "unknown_hut" } as const;
    }
    const [row] = await tx
      .insert(hutVisits)
      .values({ ...input, userId })
      .returning();
    return { ok: true, visit: row! } as const;
  });
}

/** Eigenen Besuch aendern (Huette bleibt unveraendert). */
export async function updateVisit(userId: string, id: string, input: VisitInput): Promise<VisitWriteResult> {
  const existing = await getOwnVisit(userId, id);
  if (!existing || !canEditHutVisit(userId, existing)) return { ok: false, error: "not_found" };
  if (input.tourId && input.tourId !== existing.tourId && !(await tourReadable(userId, input.tourId))) {
    return { ok: false, error: "tour_forbidden" };
  }
  const { hutRef: _ignored, ...rest } = input;
  void _ignored;
  const [row] = await db
    .update(hutVisits)
    .set(rest)
    .where(and(eq(hutVisits.id, id), eq(hutVisits.userId, userId)))
    .returning();
  return row ? { ok: true, visit: row } : { ok: false, error: "not_found" };
}

export async function deleteVisit(userId: string, id: string): Promise<boolean> {
  if (!isUuid(id)) return false;
  const rows = await db
    .delete(hutVisits)
    .where(and(eq(hutVisits.id, id), eq(hutVisits.userId, userId)))
    .returning({ id: hutVisits.id });
  return rows.length > 0;
}

/** Kennzahlen des Huettenbuchs mit Namen der Lieblingshuette und der meistbesuchten Huetten. */
export async function getHutBook(userId: string): Promise<{
  stats: HutBookStats;
  names: Map<string, string>;
}> {
  const visits = await listOwnVisits(userId);
  const stats = computeHutBookStats(visits);
  const refs = [...(stats.favorite ? [stats.favorite.hutRef] : []), ...stats.top.map((t) => t.hutRef)];
  return { stats, names: await resolveHutNames(userId, refs) };
}

export interface HutVisitExportRow {
  visit: HutVisitRow;
  hutName: string;
  range: string | null;
  ele: number | null;
  tourTitle: string | null;
  /** Begleitung am Besuch (App-Nutzer ohne E-Mail, Freitext-Namen). */
  companions: string[];
}

/** Eigene Besuche mit Huettendaten und Tourtitel fuer den CSV-Export. */
export async function listVisitsForExport(userId: string): Promise<HutVisitExportRow[]> {
  const rows = await db
    .select({ visit: hutVisits, tourTitle: tours.title })
    .from(hutVisits)
    // Titel nur von Touren, die der Nutzer (noch) lesen darf
    .leftJoin(tours, and(eq(tours.id, hutVisits.tourId), tourReadableBy(userId)))
    .where(eq(hutVisits.userId, userId))
    .orderBy(sql`${hutVisits.date} desc nulls last`, desc(hutVisits.createdAt))
    .limit(10_000);
  const refs = [...new Set(rows.map((r) => r.visit.hutRef))];
  const [companionsBy, names, overrides, customs] = await Promise.all([
    listHutVisitCompanions(
      userId,
      rows.map((r) => r.visit.id),
    ),
    resolveHutNames(userId, refs),
    loadOverrides(userId, refs),
    db.select().from(hutsCustom).where(inArray(hutsCustom.id, refs.filter((r) => r.startsWith("custom:")).map((r) => r.slice(7)).filter(isUuid))),
  ]);
  const customById = new Map(customs.map((c) => [`custom:${c.id}`, c]));
  return rows.map((r) => {
    const ref = r.visit.hutRef;
    const catalog = getCatalogHut(ref);
    const custom = customById.get(ref);
    const base: { range?: string | null; ele?: number | null } = catalog ?? { range: custom?.mountainRange, ele: custom?.ele };
    const o = overrides.get(ref);
    const range = parseOverrideValue("range", o?.get("range"));
    const ele = parseOverrideValue("ele", o?.get("ele"));
    return {
      visit: r.visit,
      hutName: names.get(ref) ?? ref,
      range: typeof range === "string" ? range : (base.range ?? null),
      ele: typeof ele === "number" ? ele : (base.ele ?? null),
      tourTitle: r.tourTitle,
      companions: (companionsBy.get(r.visit.id) ?? []).map((c) => c.name),
    };
  });
}
