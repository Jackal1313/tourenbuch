/**
 * Wendet alle Migrationen aus `drizzle/` an (idempotent).
 * Nutzung: `npm run db:migrate` (liest .env.local / .env),
 * gegen Supabase: `npm run db:migrate:supabase` (liest .env.supabase.local, nutzt
 * DATABASE_URL_MIGRATE = Session-Pooler, falls gesetzt).
 * Bewusst ohne drizzle-kit, damit es auch in schlanken Umgebungen laeuft.
 */
import { config } from "dotenv";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";

config({ path: process.env.ENV_FILE ? [process.env.ENV_FILE] : [".env.local", ".env"], quiet: true });

async function main() {
  const url = process.env.DATABASE_URL_MIGRATE || process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL fehlt");
  const client = postgres(url, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await migrate(drizzle(client), { migrationsFolder: "drizzle" });
    console.log("Migrationen angewendet.");
  } finally {
    await client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
