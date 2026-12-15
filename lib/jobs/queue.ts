/**
 * Job-Queue auf Postgres (Tabelle `jobs`).
 * - enqueue mit optionalem `runAfter`, `maxAttempts`, `dedupeKey`
 * - claim per `FOR UPDATE SKIP LOCKED` (mehrere parallele Runner moeglich)
 * - complete / fail (exponentielles Backoff) / defer (ohne Fehlversuch)
 */
import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db } from "../db";
import { jobs } from "../db/schema";
import { backoffDelayMs, STALE_LOCK_MS } from "./backoff";
import type { JobPayloads, JobType } from "./types";

export type JobRow = typeof jobs.$inferSelect;

export interface EnqueueOptions {
  runAfter?: Date;
  maxAttempts?: number;
  /** Solange ein Job mit gleichem Key pending/running ist, wird kein zweiter angelegt. */
  dedupeKey?: string;
}

/** Legt einen Job an. Liefert die ID oder null, wenn ein offener Job mit gleichem dedupeKey existiert. */
export async function enqueueJob<T extends JobType>(
  type: T,
  payload: JobPayloads[T],
  opts: EnqueueOptions = {},
): Promise<string | null> {
  const rows = await db
    .insert(jobs)
    .values({
      type,
      payload,
      runAfter: opts.runAfter ?? new Date(),
      maxAttempts: opts.maxAttempts ?? 5,
      dedupeKey: opts.dedupeKey ?? null,
    })
    .onConflictDoNothing()
    .returning({ id: jobs.id });
  return rows[0]?.id ?? null;
}

/**
 * Reserviert bis zu `limit` faellige Jobs (pending und run_after <= now, oder haengende
 * running-Jobs mit altem Lock) und setzt sie auf running (attempts + 1).
 * Haengende Jobs, deren Versuche aufgebraucht sind, werden stattdessen `failed`.
 *
 * Lock-Besitz: `attempts` dient als Fencing-Token. Ein neuer Claim erhoeht ihn; complete/fail/defer
 * wirken nur, solange der Job noch `running` mit genau dem Versuchsstand des Claimers ist.
 */
export async function claimJobs(limit: number): Promise<JobRow[]> {
  const staleSeconds = Math.round(STALE_LOCK_MS / 1000);
  await db.execute(sql`
    update ${jobs} set
      state = 'failed',
      finished_at = now(),
      locked_at = null,
      last_error = coalesce(last_error || ' | ', '') || 'Abgebrochen: Lock verwaist, keine Versuche mehr'
    where state = 'running'
      and locked_at < now() - make_interval(secs => ${staleSeconds})
      and attempts >= max_attempts
  `);
  const rows = await db.execute<{ id: string }>(sql`
    update ${jobs} set
      state = 'running',
      locked_at = now(),
      attempts = ${jobs.attempts} + 1
    where ${jobs.id} in (
      select id from ${jobs}
      where (state = 'pending' and run_after <= now())
         or (state = 'running' and locked_at < now() - make_interval(secs => ${staleSeconds}) and attempts < max_attempts)
      order by run_after
      limit ${limit}
      for update skip locked
    )
    returning id
  `);
  const ids = rows.map((r) => r.id);
  if (!ids.length) return [];
  return db.query.jobs.findMany({ where: (j, { inArray }) => inArray(j.id, ids) });
}

type ClaimedJob = Pick<JobRow, "id" | "attempts">;

/** Bedingung "Lock gehoert noch diesem Claim" (siehe claimJobs). */
const ownsLock = (job: ClaimedJob) => and(eq(jobs.id, job.id), eq(jobs.state, "running"), eq(jobs.attempts, job.attempts));

/** Erfolgreich beendet. Liefert false, wenn der Lock inzwischen einem anderen Runner gehoert. */
export async function completeJob(job: ClaimedJob): Promise<boolean> {
  const rows = await db
    .update(jobs)
    .set({ state: "done", finishedAt: new Date(), lockedAt: null, lastError: null })
    .where(ownsLock(job))
    .returning({ id: jobs.id });
  return rows.length > 0;
}

/**
 * Fehlversuch: erneut planen mit Backoff oder endgueltig `failed`.
 * "lost": Lock gehoert nicht mehr diesem Claim (nichts geaendert).
 */
export async function failJob(job: Pick<JobRow, "id" | "attempts" | "maxAttempts">, error: unknown): Promise<"retry" | "failed" | "lost"> {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const final = job.attempts >= job.maxAttempts;
  const rows = await db
    .update(jobs)
    .set(
      final
        ? { state: "failed", finishedAt: new Date(), lockedAt: null, lastError: message.slice(0, 4000) }
        : {
            state: "pending",
            lockedAt: null,
            lastError: message.slice(0, 4000),
            runAfter: new Date(Date.now() + backoffDelayMs(job.attempts)),
          },
    )
    .where(ownsLock(job))
    .returning({ id: jobs.id });
  if (!rows.length) return "lost";
  return final ? "failed" : "retry";
}

/** Verschieben ohne Fehlversuch (Versuchszaehler wird zurueckgesetzt). */
export async function deferJob(job: ClaimedJob, runAfter: Date): Promise<void> {
  await db
    .update(jobs)
    .set({ state: "pending", lockedAt: null, runAfter, attempts: sql`greatest(${jobs.attempts} - 1, 0)` })
    .where(ownsLock(job));
}
