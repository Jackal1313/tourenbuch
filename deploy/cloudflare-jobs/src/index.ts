/**
 * Cron-Worker: arbeitet die Job-Queue der App ab, wie vorher `.github/workflows/jobs.yml`.
 * Ruft `POST {APP_URL}/api/jobs/run` mehrfach hintereinander auf, solange Jobs abgearbeitet werden
 * (z. B. grosser Strava-Import). Stopp: Queue leer, nur noch verschobene Jobs oder 8 Durchlaeufe.
 * Schlaegt ein Aufruf fehl, wirft der Worker: Cloudflare zeigt den Lauf dann als Fehler (Workers -> Logs / Alerts).
 */
export interface Env {
  APP_URL: string;
  JOBS_SECRET: string;
}

const MAX_RUNS = 8;
const TIMEOUT_MS = 90_000;

async function runOnce(env: Env): Promise<{ claimed: number; deferred: number; body: string }> {
  const res = await fetch(`${env.APP_URL.replace(/\/$/, "")}/api/jobs/run`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.JOBS_SECRET}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  const body = await res.text();
  if (!res.ok) throw new Error(`jobs/run antwortet ${res.status}: ${body.slice(0, 200)}`);
  const num = (key: string) => Number(new RegExp(`"${key}":(\\d+)`).exec(body)?.[1] ?? 0);
  return { claimed: num("claimed"), deferred: num("deferred"), body };
}

const worker = {
  async scheduled(_event: unknown, env: Env): Promise<void> {
    if (!env.JOBS_SECRET) throw new Error("JOBS_SECRET nicht gesetzt (npx wrangler secret put JOBS_SECRET)");
    for (let i = 1; i <= MAX_RUNS; i++) {
      const r = await runOnce(env);
      console.log(`jobs/run #${i}: ${r.body}`);
      if (!(r.claimed > r.deferred)) break;
    }
  },

  /** Nur zum Testen: `wrangler dev --test-scheduled` bzw. GET zeigt, dass der Worker lebt (ohne Jobs auszufuehren). */
  async fetch(): Promise<Response> {
    return new Response("tourenbuch-jobs: nur per Cron-Trigger", { status: 200 });
  },
};

export default worker;
