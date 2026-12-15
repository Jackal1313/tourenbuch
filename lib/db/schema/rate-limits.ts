import { integer, pgTable, text, timestamp } from "drizzle-orm/pg-core";

/**
 * Fester-Fenster-Zaehler fuer Missbrauchsschutz (Login-Mails, spaeter weitere Endpunkte).
 * Schluessel z. B. `login:ip:<ip>` oder `login:email:<adresse>`. Alte Zeilen raeumt der
 * Cleanup-Job weg (siehe `lib/rate-limit.ts`).
 */
export const rateLimits = pgTable("rate_limits", {
  key: text("key").primaryKey(),
  windowStart: timestamp("window_start", { withTimezone: true }).notNull(),
  count: integer("count").notNull().default(0),
});
