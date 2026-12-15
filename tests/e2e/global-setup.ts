import { mkdir, rm } from "node:fs/promises";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import { ADMIN_EMAIL, AUTH_DIR, E2E_DATABASE_URL } from "./env";
import { clearMailbox } from "./helpers/mailpit";

/**
 * Setzt die E2E-Umgebung zurueck: Schema der Datenbank `tourenbuch_e2e` verwerfen, Migrationen
 * anwenden, Admin anlegen, Mailpit leeren. Refuses, auf eine andere Datenbank loszugehen.
 */
export default async function globalSetup() {
  const dbName = new URL(E2E_DATABASE_URL).pathname.replace(/^\//, "");
  if (!/e2e/.test(dbName)) throw new Error(`E2E-Setup verweigert: Datenbank "${dbName}" ist keine E2E-Datenbank.`);

  const sql = postgres(E2E_DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });
  try {
    await sql`create extension if not exists postgis`;
    await sql.unsafe("drop schema if exists public cascade; drop schema if exists drizzle cascade; create schema public;");
    await migrate(drizzle(sql), { migrationsFolder: "drizzle" });
    await sql`insert into users (id, email, name, is_admin) values (gen_random_uuid()::text, ${ADMIN_EMAIL}, 'Axel Admin', true)`;
  } finally {
    await sql.end();
  }

  await clearMailbox();
  await rm(".e2e-blobs", { recursive: true, force: true });
  await rm(AUTH_DIR, { recursive: true, force: true });
  await mkdir(AUTH_DIR, { recursive: true });
}
