/**
 * Wiederkehrende Jobs (ohne pg_cron): Bei jedem Runner-Aufruf wird geprueft, ob ein Job
 * des Typs juenger als `intervalMs` existiert; sonst wird einer angelegt.
 * Neue wiederkehrende Jobs: Eintrag in `RECURRING_JOBS` ergaenzen.
 */
import "server-only";
import { and, eq, gt } from "drizzle-orm";
import { db } from "../db";
import { jobs } from "../db/schema";
import { enqueueJob } from "./queue";
import type { JobPayloads, JobType } from "./types";

interface RecurringJob<T extends JobType = JobType> {
  type: T;
  payload: JobPayloads[T];
  intervalMs: number;
}

const DAY = 24 * 60 * 60_000;

export const RECURRING_JOBS: RecurringJob[] = [{ type: "system.cleanup", payload: {}, intervalMs: DAY }];

export async function enqueueDueRecurringJobs(now = new Date()): Promise<string[]> {
  const enqueued: string[] = [];
  for (const r of RECURRING_JOBS) {
    const since = new Date(now.getTime() - r.intervalMs);
    const [recent] = await db
      .select({ id: jobs.id })
      .from(jobs)
      .where(and(eq(jobs.type, r.type), gt(jobs.createdAt, since)))
      .limit(1);
    if (recent) continue;
    const id = await enqueueJob(r.type, r.payload, { dedupeKey: `recurring:${r.type}` });
    if (id) enqueued.push(r.type);
  }
  return enqueued;
}
