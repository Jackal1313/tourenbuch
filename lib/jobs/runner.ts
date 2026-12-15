/**
 * Arbeitet faellige Jobs ab, bis das Zeitbudget aufgebraucht oder die Queue leer ist.
 * Aufgerufen von `POST /api/jobs/run` (GitHub Actions alle 15 min) – oder lokal per curl.
 */
import "server-only";
import "./handlers";
import { claimJobs, completeJob, deferJob, failJob } from "./queue";
import { getJobHandler } from "./registry";
import { JobDeferError } from "./types";

export interface RunSummary {
  claimed: number;
  done: number;
  retried: number;
  failed: number;
  deferred: number;
  durationMs: number;
}

export async function runJobs(opts: { timeBudgetMs?: number; batchSize?: number } = {}): Promise<RunSummary> {
  const started = Date.now();
  const budget = opts.timeBudgetMs ?? 45_000;
  const batchSize = opts.batchSize ?? 5;
  const summary: RunSummary = { claimed: 0, done: 0, retried: 0, failed: 0, deferred: 0, durationMs: 0 };

  while (Date.now() - started < budget) {
    const batch = await claimJobs(batchSize);
    if (!batch.length) break;
    summary.claimed += batch.length;

    for (const job of batch) {
      const handler = getJobHandler(job.type);
      try {
        if (!handler) throw new Error(`Kein Handler fuer Job-Typ "${job.type}"`);
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await handler(job.payload as any, { jobId: job.id, attempt: job.attempts, maxAttempts: job.maxAttempts });
        await completeJob(job);
        summary.done++;
      } catch (err) {
        if (err instanceof JobDeferError) {
          await deferJob(job, err.runAfter);
          summary.deferred++;
        } else {
          console.error(`[jobs] ${job.type} (${job.id}) Versuch ${job.attempts} fehlgeschlagen:`, err);
          const outcome = await failJob(job, err);
          if (outcome === "failed") summary.failed++;
          else if (outcome === "retry") summary.retried++;
        }
      }
    }
  }

  summary.durationMs = Date.now() - started;
  return summary;
}
