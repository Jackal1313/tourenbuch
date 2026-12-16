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
    max: Number(process.env.DATABASE_POOL_MAX ?? 1),
    // Serverless: Instanzen werden eingefroren, Pooler schliesst derweil die Sockets.
    // Kurze Idle-/Lebenszeit, damit selten tote Verbindungen wiederverwendet werden.
    idle_timeout: 5,
    max_lifetime: 60,
    connect_timeout: 5,
    keep_alive: 10,
  });
}

/** Ein Pool pro Prozess (im Dev-Modus ueber HMR hinweg wiederverwendet). */
export const sqlClient: postgres.Sql = globalForDb.__tbSql ?? createClient();
if (process.env.NODE_ENV !== "production") globalForDb.__tbSql = sqlClient;

export const db: Database = drizzle(sqlClient, { schema });
export { schema };
