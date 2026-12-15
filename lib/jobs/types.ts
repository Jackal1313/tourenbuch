/**
 * Typisierte Job-Payloads. Features ergaenzen ihre Jobs per Declaration Merging,
 * z. B. in `lib/weather/jobs.ts`:
 *
 *   declare module "@/lib/jobs/types" {
 *     interface JobPayloads {
 *       "weather.fetch": { tourId: string };
 *     }
 *   }
 *
 * Danach sind `enqueueJob("weather.fetch", { tourId })` und
 * `registerJobHandler("weather.fetch", async (payload) => ...)` typgeprueft.
 * Konvention fuer Typnamen: `<bereich>.<aktion>` (z. B. `strava.fetchStreams`).
 */
export interface JobPayloads {
  /** Aufraeumen: alte erledigte Jobs, abgelaufene Sessions/Tokens/Einladungen. */
  "system.cleanup": Record<string, never>;
  /** Test-/Diagnose-Job ohne Wirkung. */
  "system.noop": { note?: string };
}

export type JobType = keyof JobPayloads;

export interface JobContext {
  jobId: string;
  /** Bisherige Versuche inkl. des laufenden (1 = erster Versuch). */
  attempt: number;
  maxAttempts: number;
}

export type JobHandler<T extends JobType> = (payload: JobPayloads[T], ctx: JobContext) => Promise<void>;

/**
 * Vom Handler werfen, um den Job ohne Fehlversuch spaeter erneut auszufuehren
 * (z. B. Strava-Rate-Limit: `throw new JobDeferError(new Date(Date.now() + 15 * 60_000))`).
 */
export class JobDeferError extends Error {
  constructor(
    public readonly runAfter: Date,
    message = "Job verschoben",
  ) {
    super(message);
    this.name = "JobDeferError";
  }
}
