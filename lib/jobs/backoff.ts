/** Exponentielles Backoff fuer fehlgeschlagene Jobs: 1 min, 2 min, 4 min, ... max. 6 h. */
export const BACKOFF_BASE_MS = 60_000;
export const BACKOFF_MAX_MS = 6 * 60 * 60_000;

export function backoffDelayMs(attempt: number): number {
  const n = Math.max(1, Math.floor(attempt));
  return Math.min(BACKOFF_BASE_MS * 2 ** (n - 1), BACKOFF_MAX_MS);
}

/** Running-Jobs, deren Lock aelter ist, gelten als abgestuerzt und werden erneut vergeben. */
export const STALE_LOCK_MS = 10 * 60_000;
