/**
 * Datenbank-Client (Drizzle + postgres.js). Nur serverseitig.
 * `DATABASE_URL` zeigt lokal auf den PostGIS-Container, in der Cloud auf Supabase
 * (Pooler im Transaktionsmodus -> `prepare: false`).
 */
import "server-only";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema";

export type Database = PostgresJsDatabase<typeof schema>;

const globalForDb = globalThis as unknown as { __tbSql?: postgres.Sql };

function createClient(): postgres.Sql {
  return postgres(process.env.DATABASE_URL ?? "postgres://localhost:5432/tourenbuch", {
    prepare: false,
    max: Number(process.env.DATABASE_POOL_MAX ?? 5),
    idle_timeout: 20,
    connect_timeout: 10,
  });
}

/** Ein Pool pro Prozess (im Dev-Modus ueber HMR hinweg wiederverwendet). */
export const sqlClient: postgres.Sql = globalForDb.__tbSql ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__tbSql = sqlClient;

export const db: Database = drizzle(sqlClient, { schema });
export { schema };
