/** Ergebnis je URL-Import (Parser-Ueberwachung), ohne URL-Inhalt und ohne Personenbezug. */
import { boolean, index, pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

export const importEvents = pgTable(
  "import_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    /** Importer-ID (`lib/importers/*`, z. B. `komoot`) oder `generic`. */
    site: text("site").notNull(),
    ok: boolean("ok").notNull(),
    errorCode: text("error_code"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("import_events_at_idx").on(t.at), index("import_events_site_at_idx").on(t.site, t.at)],
);
