/**
 * Huettenkatalog-Tabellen. Der Katalog selbst (Hutres + OSM) liegt NICHT in der DB,
 * sondern in `data/huts.json.gz`; hier nur eigene Eintraege, Besuche und Korrekturen,
 * jeweils ueber die stabile `hut_ref` (`hutres:<id>` / `osm:<id>` / `custom:<uuid>`).
 */
import {
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { HutRef } from "../../types";
import { users } from "./auth";
import { customHutTypeEnum, hutStayKindEnum, seasonEnum } from "./enums";
import { tours } from "./tours";

/** Eigene Eintraege (Alm, Gasthaus, fehlende Huette), fuer alle Nutzer sichtbar. hut_ref = `custom:<id>`. */
export const hutsCustom = pgTable("huts_custom", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  lat: doublePrecision("lat").notNull(),
  lon: doublePrecision("lon").notNull(),
  ele: integer("ele"),
  type: customHutTypeEnum("type").notNull().default("hut"),
  /** Gebirge/Gebirgsgruppe. */
  mountainRange: text("mountain_range"),
  website: text("website"),
  notes: text("notes"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const hutVisits = pgTable(
  "hut_visits",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    date: date("date", { mode: "string" }),
    /** 0 = Einkehr. */
    nights: smallint("nights").notNull().default(0),
    kind: hutStayKindEnum("kind").notNull().default("stop"),
    /** Aus Datum vorgeschlagen, aenderbar. */
    season: seasonEnum("season"),
    winterraum: boolean("winterraum").notNull().default(false),
    tourId: uuid("tour_id").references(() => tours.id, { onDelete: "set null" }),
    rating: smallint("rating"),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("hut_visits_user_idx").on(t.userId),
    index("hut_visits_hut_idx").on(t.hutRef),
    // Besuche einer Tour (Abgleich beim Speichern)
    index("hut_visits_tour_idx").on(t.tourId),
  ],
);

/** Persoenliche Korrekturen/Ergaenzungen am Katalog (nur fuer `user_id` sichtbar); ueberleben jede Katalog-Aktualisierung. */
export const hutOverrides = pgTable(
  "hut_overrides",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    /** Feldname im Katalogeintrag, z. B. `mountainRange`, `phone`, `notes`. */
    field: text("field").notNull(),
    value: jsonb("value"),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("hut_overrides_user_ref_field_idx").on(t.userId, t.hutRef, t.field)],
);

/** Kommentare zu einer Huette, fuer alle Nutzer sichtbar. */
export const hutComments = pgTable(
  "hut_comments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hut_comments_ref_idx").on(t.hutRef, t.createdAt)],
);

/** Aenderungsvorschlaege fuer Katalogwerte; der Admin uebernimmt oder lehnt ab. */
export const hutSuggestions = pgTable(
  "hut_suggestions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    field: text("field").notNull(),
    value: jsonb("value").notNull(),
    /** Wert zum Zeitpunkt des Vorschlags (fuer den Vergleich), null = leer. */
    oldValue: jsonb("old_value"),
    reason: text("reason"),
    /** `open` | `accepted` | `rejected`. */
    status: text("status").notNull().default("open"),
    decidedBy: text("decided_by").references(() => users.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("hut_suggestions_status_idx").on(t.status, t.createdAt), index("hut_suggestions_ref_idx").on(t.hutRef)],
);

/** Vom Admin uebernommene Korrekturen am Katalog, gelten fuer alle Nutzer (persoenliche Werte gehen vor). */
export const hutPatches = pgTable(
  "hut_patches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    field: text("field").notNull(),
    value: jsonb("value").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [uniqueIndex("hut_patches_ref_field_idx").on(t.hutRef, t.field)],
);

/** Abgelehnte Einkehr-/Uebernachtungsvorschlaege aus dem Track (je Huette, Tag/Nacht und Art). */
export const hutStayDismissals = pgTable(
  "hut_stay_dismissals",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    date: date("date", { mode: "string" }).notNull(),
    kind: hutStayKindEnum("kind").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("hut_stay_dismissals_user_ref_date_kind_idx").on(t.userId, t.hutRef, t.date, t.kind)],
);
