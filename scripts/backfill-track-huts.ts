/**
 * Nachlauf: Huetten am Track (<= 100 m) fuer alle vorhandenen Touren mit Track berechnen und in
 * `tour_track_huts` speichern. Idempotent; ohne Argument nur Touren ohne Ergebnis (`track_huts_at` leer),
 * mit `--all` alle Touren neu (z. B. nach Katalog-Update).
 * Ladefehler des Original-GPX (z. B. S3/TLS) zaehlen als Fehler der Tour (Zeilen bleiben unveraendert,
 * Exit-Code 1), es wird nicht still auf den Track ohne Zeitstempel zurueckgefallen. Laeuft S3 vom lokalen
 * Rechner nicht, stattdessen serverseitig: `npm run backfill:track-huts:enqueue` (siehe dort).
 * Nutzung: `npm run backfill:track-huts` (liest .env.local / .env), gegen Supabase:
 *   `ENV_FILE=.env.supabase.local npm run backfill:track-huts`
 */
import { config } from "dotenv";
import { isNull, sql } from "drizzle-orm";

config({ path: process.env.ENV_FILE ? [process.env.ENV_FILE] : [".env.local", ".env"], quiet: true });

async function main() {
  const all = process.argv.includes("--all");
  const { db, sqlClient } = await import("../lib/db");
  const { tours } = await import("../lib/db/schema");
  const { refreshTrackHuts } = await import("../lib/db/repos/tour-huts");
  try {
    const rows = await db
      .select({ id: tours.id, ownerId: tours.ownerId, track: tours.track })
      .from(tours)
      .where(all ? sql`true` : isNull(tours.trackHutsAt));
    let withHuts = 0;
    let failed = 0;
    for (const [i, t] of rows.entries()) {
      try {
        const n = await refreshTrackHuts(t.ownerId, t.id, t.track, undefined, { strict: true });
        if (n > 0) withHuts++;
      } catch (err) {
        failed++;
        console.error(`Tour ${t.id} fehlgeschlagen:`, err instanceof Error ? err.message : err);
      }
      if ((i + 1) % 25 === 0) console.log(`${i + 1}/${rows.length} ...`);
    }
    console.log(`Fertig: ${rows.length} Touren verarbeitet, ${withHuts} mit Huetten am Track, ${failed} Fehler.`);
    if (failed) process.exitCode = 1;
  } finally {
    await sqlClient.end({ timeout: 5 });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
