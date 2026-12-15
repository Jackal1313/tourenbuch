/**
 * Routenkatalog (`routes`): gemeinsam fuer alle Nutzer, waechst aus den Eingaben beim Speichern von Touren.
 * Der Katalog ist bewusst fuer alle angemeldeten Nutzer les- und erweiterbar (kein Besitzer-Konzept).
 */
import "server-only";
import { and, asc, eq, ilike, isNull, or, sql, type SQL } from "drizzle-orm";
import type { DifficultyScale } from "../../types";
import { db } from "../index";
import { routes } from "../schema";

export type RouteRow = typeof routes.$inferSelect;

export interface RouteSuggestion {
  id: string;
  name: string;
  peakName: string;
  defaultScale: DifficultyScale | null;
  defaultGrade: string | null;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Routen eines Gipfels (OSM-ID, sonst Name), optional gefiltert nach Namensteil. */
export async function searchRoutes(opts: { peakOsmId?: number | null; peakName?: string; q?: string; limit?: number }): Promise<RouteSuggestion[]> {
  const conds: SQL[] = [];
  if (opts.peakOsmId) {
    conds.push(eq(routes.peakOsmId, opts.peakOsmId));
  } else if (opts.peakName?.trim()) {
    conds.push(and(isNull(routes.peakOsmId), ilike(routes.peakName, escapeLike(opts.peakName.trim())))!);
  }
  if (opts.q?.trim()) conds.push(ilike(routes.name, `%${escapeLike(opts.q.trim())}%`));
  const rows = await db
    .select({
      id: routes.id,
      name: routes.name,
      peakName: routes.peakName,
      defaultScale: routes.defaultScale,
      defaultGrade: routes.defaultGrade,
    })
    .from(routes)
    .where(conds.length ? and(...conds) : undefined)
    .orderBy(asc(routes.name))
    .limit(Math.min(opts.limit ?? 15, 50));
  return rows;
}

export interface RouteInput {
  routeId?: string | null;
  name: string;
  scale?: DifficultyScale | null;
  grade?: string | null;
}

type Tx = Pick<typeof db, "select" | "insert">;

/**
 * Liefert die ID der Route: vorhandene (`routeId` existiert) oder per Peak+Name gefundene,
 * sonst wird sie neu angelegt. Laeuft im Aufrufer-Transaktionskontext (`tx`).
 */
export async function resolveRoute(
  tx: Tx,
  userId: string,
  peak: { osmId?: number | null; name: string },
  input: RouteInput,
): Promise<string> {
  const peakCond = peak.osmId ? eq(routes.peakOsmId, peak.osmId) : and(isNull(routes.peakOsmId), eq(routes.peakName, peak.name));
  if (input.routeId) {
    // Nur Routen DIESES Gipfels uebernehmen (sonst liesse sich eine fremde Route an jeden Gipfel haengen)
    const samePeak = peak.osmId
      ? eq(routes.peakOsmId, peak.osmId)
      : and(isNull(routes.peakOsmId), sql`lower(${routes.peakName}) = lower(${peak.name})`);
    const [hit] = await tx.select({ id: routes.id }).from(routes).where(and(eq(routes.id, input.routeId), samePeak)).limit(1);
    if (hit) return hit.id;
  }
  const [existing] = await tx
    .select({ id: routes.id })
    .from(routes)
    .where(and(peakCond, sql`lower(${routes.name}) = lower(${input.name})`))
    .limit(1);
  if (existing) return existing.id;
  const [created] = await tx
    .insert(routes)
    .values({
      peakOsmId: peak.osmId ?? null,
      peakName: peak.name,
      name: input.name,
      defaultScale: input.scale ?? null,
      defaultGrade: input.scale && input.grade ? input.grade : null,
      createdBy: userId,
    })
    .returning({ id: routes.id });
  return created!.id;
}

/** Fuer die Bearbeiten-Ansicht: Standard-Schwierigkeit einer Route nachladen. */
export async function getRoutes(ids: string[]): Promise<RouteRow[]> {
  if (!ids.length) return [];
  return db.select().from(routes).where(or(...ids.map((id) => eq(routes.id, id)))!);
}
