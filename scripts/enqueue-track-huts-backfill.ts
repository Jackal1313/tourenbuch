/**
 * Legt den ersten Job `track-huts-backfill` in die Datenbank (Huetten am Track fuer Touren nachberechnen,
 * serverseitig, wo der S3-Zugriff funktioniert). Ohne Argument nur Touren mit leerem `track_huts_at`,
 * mit `--all` alle Touren. Der Job verarbeitet je Lauf wenige Touren und reiht sich selbst fuer die
 * naechste Seite ein.
 *
 * Nutzung: `ENV_FILE=.env.supabase.local npm run backfill:track-huts:enqueue [-- --all]`
 *
 * Abgearbeitet wird er vom Job-Runner. Ein Aufruf von /api/jobs/run holt wiederholt Jobs (Batches zu 5)
 * bis zu 55 s lang, also mehrere Seiten pro Aufruf; folgende Seiten sind sofort faellig. Anstossen:
 *   curl -X POST -H "Authorization: Bearer $JOBS_SECRET" <APP_URL>/api/jobs/run
 * und wiederholen, bis nichts mehr offen ist (Tabelle jobs: keine pending/running-Zeilen vom Typ
 * track-huts-backfill; Ergebnis steht im Vercel-Log: "[track-huts-backfill] Fertig: ...").
 */
import { config } from "dotenv";

config({ path: process.env.ENV_FILE ? [process.env.ENV_FILE] : [".env.local", ".env"], quiet: true });

async function main() {
  const all = process.argv.includes("--all");
  const { sqlClient } = await import("../lib/db");
  const { enqueueJob } = await import("../lib/jobs/queue");
  try {
    const id = await enqueueJob("track-huts-backfill", all ? { all: true } : {}, { dedupeKey: "track-huts-backfill:start", maxAttempts: 3 });
    console.log(id ? `Job angelegt: ${id}${all ? " (alle Touren)" : " (nur Touren ohne Ergebnis)"}` : "Es gibt schon einen offenen Start-Job, nichts angelegt.");
  } finally {
    await sqlClient.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
