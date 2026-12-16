/**
 * Erreichbarkeit der Datenbank. Wichtig, weil Auth.js Datenbankfehler beim Laden der Session
 * verschluckt und `null` ("nicht angemeldet") liefert: ohne diese Pruefung landen Angemeldete bei
 * einem DB-Ausfall auf /login und halten das fuer eine Abmeldung.
 */
import "server-only";
import { sql } from "drizzle-orm";
import { db } from "./db";

/** DB ist (vorerst) nicht erreichbar; die Wartungsseite (`app/error.tsx`) uebernimmt. */
export class ServiceUnavailableError extends Error {
  constructor() {
    super("Datenbank nicht erreichbar");
    this.name = "ServiceUnavailableError";
  }
}

const PING_TIMEOUT_MS = 6000;

export async function isDbReachable(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      db.execute(sql`select 1`),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), PING_TIMEOUT_MS);
      }),
    ]);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}
