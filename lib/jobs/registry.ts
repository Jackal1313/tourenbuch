/**
 * Handler-Registry. Handler werden in `lib/jobs/handlers/index.ts` registriert
 * (eine Import-Zeile je Feature-Modul), damit der Runner alle kennt.
 */
import type { JobHandler, JobType } from "./types";

const handlers = new Map<string, JobHandler<JobType>>();

export function registerJobHandler<T extends JobType>(type: T, handler: JobHandler<T>): void {
  if (handlers.has(type)) throw new Error(`Job-Handler fuer "${type}" ist bereits registriert`);
  handlers.set(type, handler as unknown as JobHandler<JobType>);
}

export function getJobHandler(type: string): JobHandler<JobType> | undefined {
  return handlers.get(type);
}

export function registeredJobTypes(): string[] {
  return [...handlers.keys()].sort();
}

/** Nur fuer Tests. */
export function __resetJobHandlers(): void {
  handlers.clear();
}
