/**
 * Strava-Eingang (`strava_inbox`). Jede Funktion nimmt die `userId` und schraenkt per
 * `stravaInboxOwnedBy` (lib/authz.ts) auf eigene Zeilen ein – fremde IDs werden still ignoriert.
 * Nichts hier legt Touren an; das macht ausschliesslich der Job `strava.fetchStreams`
 * fuer vom Nutzer bestaetigte Zeilen.
 */
import "server-only";
import { and, asc, desc, eq, gt, inArray, isNotNull, sql, type SQL } from "drizzle-orm";
import { stravaInboxOwnedBy } from "../../authz";
import type { InboxSummary } from "../../strava/activities";
import type { StravaInboxState } from "../../types";
import { db } from "../index";
import { stravaAccounts, stravaInbox, tours } from "../schema";

export type StravaInboxRow = typeof stravaInbox.$inferSelect;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Obergrenze fuer eine Mehrfachauswahl (Schutz vor riesigen Anfragen). */
export const MAX_SELECTION = 2000;

/** Gueltige, eindeutige UUIDs aus einer Auswahl (max. MAX_SELECTION). */
export function sanitizeIds(ids: readonly unknown[]): string[] {
  return [...new Set(ids.filter((x): x is string => typeof x === "string" && UUID.test(x)))].slice(0, MAX_SELECTION);
}

/** Tour-IDs bereits importierter Strava-Aktivitaeten (Dedup gegen `tours.external_id`). */
async function existingStravaTours(userId: string, activityIds: number[]): Promise<Map<number, string>> {
  if (!activityIds.length) return new Map();
  const rows = await db
    .select({ id: tours.id, externalId: tours.externalId })
    .from(tours)
    .where(
      and(
        eq(tours.ownerId, userId),
        eq(tours.source, "strava"),
        inArray(
          tours.externalId,
          activityIds.map((a) => String(a)),
        ),
      ),
    );
  return new Map(rows.map((r) => [Number(r.externalId), r.id]));
}

/**
 * Uebersichtsdaten in den Eingang legen (Erstbefuellung). Bestehende Zeilen (auch ignorierte)
 * bleiben unveraendert; bereits als Tour vorhandene Aktivitaeten kommen als `imported` hinein.
 * Liefert die Zahl neu angelegter Zeilen.
 */
export async function addInboxSummaries(userId: string, items: InboxSummary[]): Promise<number> {
  if (!items.length) return 0;
  const known = await existingStravaTours(
    userId,
    items.map((i) => i.activityId),
  );
  const rows = await db
    .insert(stravaInbox)
    .values(
      items.map((i) => {
        const tourId = known.get(i.activityId);
        return { userId, ...i, state: tourId ? ("imported" as const) : ("pending" as const), tourId: tourId ?? null };
      }),
    )
    .onConflictDoNothing({ target: [stravaInbox.userId, stravaInbox.activityId] })
    .returning({ id: stravaInbox.id });
  return rows.length;
}

/**
 * Neue/geaenderte Aktivitaet per Webhook: neue Zeile als `pending`; bestehende Zeile bekommt die
 * neuen Uebersichtsdaten, der Status bleibt (ignoriert bleibt ignoriert). Bei importierten Zeilen
 * wird nur `remote_updated_at` gesetzt – die Tour wird nicht ueberschrieben.
 */
export async function upsertInboxFromWebhook(userId: string, item: InboxSummary, aspect: "create" | "update"): Promise<void> {
  const known = await existingStravaTours(userId, [item.activityId]);
  const tourId = known.get(item.activityId) ?? null;
  await db
    .insert(stravaInbox)
    .values({ userId, ...item, state: tourId ? "imported" : "pending", tourId })
    .onConflictDoUpdate({
      target: [stravaInbox.userId, stravaInbox.activityId],
      set: {
        name: item.name,
        type: item.type,
        startDate: item.startDate,
        distance: item.distance,
        elevGain: item.elevGain,
        movingTime: item.movingTime,
        summaryPolyline: item.summaryPolyline,
        remoteDeletedAt: null,
        ...(aspect === "update"
          ? { remoteUpdatedAt: sql`case when ${stravaInbox.state} = 'imported' then now() else ${stravaInbox.remoteUpdatedAt} end` }
          : {}),
      },
    });
}

/**
 * Aktivitaet in Strava geloescht: nicht importierte Zeilen verschwinden aus dem Eingang,
 * importierte werden nur markiert (die Tour bleibt).
 */
export async function applyRemoteDelete(userId: string, activityId: number): Promise<void> {
  await db
    .delete(stravaInbox)
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.activityId, activityId), sql`${stravaInbox.state} <> 'imported'`));
  await db
    .update(stravaInbox)
    .set({ remoteDeletedAt: new Date() })
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.activityId, activityId), eq(stravaInbox.state, "imported")));
}

export interface InboxFilters {
  year?: number;
  type?: string;
  state?: StravaInboxState;
  /** Nur Aktivitaeten mit mehr Anstieg (Hoehenmeter). */
  minElev?: number;
}

/** Hoechstzahl angezeigter Zeilen je Filter. */
export const INBOX_LIST_LIMIT = 1000;

export async function listInbox(userId: string, f: InboxFilters = {}): Promise<{ rows: StravaInboxRow[]; truncated: boolean }> {
  const conds: SQL[] = [stravaInboxOwnedBy(userId)];
  if (f.state) conds.push(eq(stravaInbox.state, f.state));
  if (f.type) conds.push(eq(stravaInbox.type, f.type));
  if (f.minElev != null) conds.push(gt(stravaInbox.elevGain, f.minElev));
  if (f.year) conds.push(sql`extract(year from ${stravaInbox.startDate} at time zone 'Europe/Berlin') = ${f.year}`);
  const rows = await db
    .select()
    .from(stravaInbox)
    .where(and(...conds))
    .orderBy(desc(stravaInbox.startDate))
    .limit(INBOX_LIST_LIMIT + 1);
  return { rows: rows.slice(0, INBOX_LIST_LIMIT), truncated: rows.length > INBOX_LIST_LIMIT };
}

export interface InboxOverview {
  years: number[];
  types: string[];
  counts: Record<StravaInboxState, number>;
}

export async function inboxOverview(userId: string): Promise<InboxOverview> {
  const [years, types, counts] = await Promise.all([
    db
      .selectDistinct({ y: sql<number>`extract(year from ${stravaInbox.startDate} at time zone 'Europe/Berlin')::int` })
      .from(stravaInbox)
      .where(stravaInboxOwnedBy(userId)),
    db.selectDistinct({ t: stravaInbox.type }).from(stravaInbox).where(stravaInboxOwnedBy(userId)).orderBy(asc(stravaInbox.type)),
    db
      .select({ state: stravaInbox.state, n: sql<number>`count(*)::int` })
      .from(stravaInbox)
      .where(stravaInboxOwnedBy(userId))
      .groupBy(stravaInbox.state),
  ]);
  const c: Record<StravaInboxState, number> = { pending: 0, accepted: 0, ignored: 0, imported: 0 };
  for (const r of counts) c[r.state] = r.n;
  return { years: years.map((r) => r.y).sort((a, b) => b - a), types: types.map((r) => r.t), counts: c };
}

/** Offene Laeufe ("Run") mit mehr als `minElev` Hoehenmetern (evtl. Trailruns, Hinweis-Banner). */
export async function countPendingRunsAbove(userId: string, minElev: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(stravaInbox)
    .where(
      and(stravaInboxOwnedBy(userId), eq(stravaInbox.state, "pending"), eq(stravaInbox.type, "Run"), gt(stravaInbox.elevGain, minElev)),
    );
  return row?.n ?? 0;
}

/** Anzahl offener Eintraege (Badge in der Navigation). */
export async function countPendingInbox(userId: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(stravaInbox)
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.state, "pending")));
  return row?.n ?? 0;
}

/** Ausgewaehlte offene/ignorierte Zeilen als `accepted` markieren; liefert deren Aktivitaets-IDs. */
export async function acceptInboxItems(userId: string, ids: readonly unknown[]): Promise<number[]> {
  const clean = sanitizeIds(ids);
  if (!clean.length) return [];
  const rows = await db
    .update(stravaInbox)
    .set({ state: "accepted", importError: null })
    .where(and(stravaInboxOwnedBy(userId), inArray(stravaInbox.id, clean), inArray(stravaInbox.state, ["pending", "ignored"])))
    .returning({ activityId: stravaInbox.activityId });
  return rows.map((r) => r.activityId);
}

export async function ignoreInboxItems(userId: string, ids: readonly unknown[]): Promise<number> {
  const clean = sanitizeIds(ids);
  if (!clean.length) return 0;
  const rows = await db
    .update(stravaInbox)
    .set({ state: "ignored", importError: null })
    .where(and(stravaInboxOwnedBy(userId), inArray(stravaInbox.id, clean), eq(stravaInbox.state, "pending")))
    .returning({ id: stravaInbox.id });
  return rows.length;
}

export async function restoreInboxItems(userId: string, ids: readonly unknown[]): Promise<number> {
  const clean = sanitizeIds(ids);
  if (!clean.length) return 0;
  const rows = await db
    .update(stravaInbox)
    .set({ state: "pending" })
    .where(and(stravaInboxOwnedBy(userId), inArray(stravaInbox.id, clean), eq(stravaInbox.state, "ignored")))
    .returning({ id: stravaInbox.id });
  return rows.length;
}

export async function getInboxItem(userId: string, activityId: number): Promise<StravaInboxRow | null> {
  const [row] = await db
    .select()
    .from(stravaInbox)
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.activityId, activityId)))
    .limit(1);
  return row ?? null;
}

export async function markInboxImported(userId: string, activityId: number, tourId: string): Promise<void> {
  await db
    .update(stravaInbox)
    .set({ state: "imported", tourId, importError: null })
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.activityId, activityId)));
}

/** Import endgueltig gescheitert: zurueck auf `pending` mit Fehlermeldung. */
export async function markInboxImportFailed(userId: string, activityId: number, message: string): Promise<void> {
  await db
    .update(stravaInbox)
    .set({ state: "pending", importError: message.slice(0, 500) })
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.activityId, activityId), eq(stravaInbox.state, "accepted")));
}

/** Aktivitaets-IDs, die auf den Import warten (z. B. nach erneutem Verbinden neu einplanen). */
export async function acceptedActivityIds(userId: string): Promise<number[]> {
  const rows = await db
    .select({ activityId: stravaInbox.activityId })
    .from(stravaInbox)
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.state, "accepted")));
  return rows.map((r) => r.activityId);
}

export interface StravaStatus {
  connected: boolean;
  athleteId: number | null;
  scope: string | null;
  connectedAt: Date | null;
  reauthRequired: boolean;
  backfillPage: number;
  backfillDone: boolean;
  inboxTotal: number;
  counts: Record<StravaInboxState, number>;
  /** Importierte Zeilen, deren Aktivitaet in Strava geaendert/geloescht wurde. */
  remoteChanged: number;
}

/** Verbindungsstatus fuer Einstellungen und Eingang (ohne Tokens). */
export async function getStravaStatus(userId: string): Promise<StravaStatus> {
  const [[acct], overview, [changed]] = await Promise.all([
    db
      .select({
        athleteId: stravaAccounts.athleteId,
        scope: stravaAccounts.scope,
        connectedAt: stravaAccounts.connectedAt,
        reauthRequired: stravaAccounts.reauthRequired,
        backfillPage: stravaAccounts.backfillPage,
        backfillDone: stravaAccounts.backfillDone,
      })
      .from(stravaAccounts)
      .where(eq(stravaAccounts.userId, userId))
      .limit(1),
    inboxOverview(userId),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(stravaInbox)
      .where(
        and(
          stravaInboxOwnedBy(userId),
          eq(stravaInbox.state, "imported"),
          sql`(${isNotNull(stravaInbox.remoteUpdatedAt)} or ${isNotNull(stravaInbox.remoteDeletedAt)})`,
        ),
      ),
  ]);
  const c = overview.counts;
  return {
    connected: Boolean(acct),
    athleteId: acct?.athleteId ?? null,
    scope: acct?.scope ?? null,
    connectedAt: acct?.connectedAt ?? null,
    reauthRequired: acct?.reauthRequired ?? false,
    backfillPage: acct?.backfillPage ?? 1,
    backfillDone: acct?.backfillDone ?? false,
    inboxTotal: c.pending + c.accepted + c.ignored + c.imported,
    counts: c,
    remoteChanged: changed?.n ?? 0,
  };
}

/** Erstbefuellung von vorn beginnen (bestehende Eingangszeilen bleiben, Dubletten werden uebersprungen). */
export async function resetBackfill(userId: string): Promise<boolean> {
  const rows = await db
    .update(stravaAccounts)
    .set({ backfillPage: 1, backfillDone: false })
    .where(eq(stravaAccounts.userId, userId))
    .returning({ userId: stravaAccounts.userId });
  return rows.length > 0;
}

/** Hinweis "in Strava geaendert/geloescht" quittieren. */
export async function clearRemoteFlags(userId: string, ids: readonly unknown[]): Promise<number> {
  const clean = sanitizeIds(ids);
  if (!clean.length) return 0;
  const rows = await db
    .update(stravaInbox)
    .set({ remoteUpdatedAt: null, remoteDeletedAt: null })
    .where(and(stravaInboxOwnedBy(userId), inArray(stravaInbox.id, clean)))
    .returning({ id: stravaInbox.id });
  return rows.length;
}

/** Inbox-Zeile, aus der eine Tour importiert wurde (fuer den Hinweis "in Strava geaendert/geloescht"); nur eigene Zeilen. */
export async function getInboxForTour(
  userId: string,
  tourId: string,
): Promise<Pick<StravaInboxRow, "remoteUpdatedAt" | "remoteDeletedAt"> | null> {
  if (!/^[0-9a-f-]{36}$/i.test(tourId)) return null;
  const [row] = await db
    .select({ remoteUpdatedAt: stravaInbox.remoteUpdatedAt, remoteDeletedAt: stravaInbox.remoteDeletedAt })
    .from(stravaInbox)
    .where(and(stravaInboxOwnedBy(userId), eq(stravaInbox.tourId, tourId)))
    .limit(1);
  return row ?? null;
}
