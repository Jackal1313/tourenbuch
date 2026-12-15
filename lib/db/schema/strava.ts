import {
  bigint,
  boolean,
  index,
  integer,
  pgTable,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { users } from "./auth";
import { stravaInboxStateEnum } from "./enums";
import { tours } from "./tours";

/** Verbundenes Strava-Konto. Tokens verschluesselt (AES-GCM, Schluessel aus Env) speichern. */
export const stravaAccounts = pgTable("strava_accounts", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  athleteId: bigint("athlete_id", { mode: "number" }).notNull().unique(),
  accessTokenEnc: text("access_token_enc").notNull(),
  refreshTokenEnc: text("refresh_token_enc").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  scope: text("scope"),
  /** Naechste Seite fuer die Erstbefuellung (`/athlete/activities`, 200 je Seite). */
  backfillPage: integer("backfill_page").notNull().default(1),
  backfillDone: boolean("backfill_done").notNull().default(false),
  /** Token-Refresh endgueltig fehlgeschlagen (widerrufen o. Ae.): Nutzer muss neu verbinden. */
  reauthRequired: boolean("reauth_required").notNull().default(false),
  connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Strava-Eingang: nur Uebersichtsdaten; nichts landet ohne Bestaetigung im Tourenbuch. */
export const stravaInbox = pgTable(
  "strava_inbox",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    activityId: bigint("activity_id", { mode: "number" }).notNull(),
    name: text("name").notNull(),
    /** Strava `sport_type` (Hike, BackcountrySki, ...). */
    type: text("type").notNull(),
    startDate: timestamp("start_date", { withTimezone: true }).notNull(),
    distance: real("distance"),
    elevGain: real("elev_gain"),
    movingTime: integer("moving_time"),
    summaryPolyline: text("summary_polyline"),
    state: stravaInboxStateEnum("state").notNull().default("pending"),
    tourId: uuid("tour_id").references(() => tours.id, { onDelete: "set null" }),
    /** Letzter Fehler beim Import (Streams/Tour anlegen); Zeile steht dann wieder auf `pending`. */
    importError: text("import_error"),
    /** Aktivitaet wurde in Strava nach dem Import geaendert (Webhook); Tour bleibt unveraendert. */
    remoteUpdatedAt: timestamp("remote_updated_at", { withTimezone: true }),
    /** Aktivitaet wurde in Strava geloescht (Webhook); importierte Tour bleibt erhalten. */
    remoteDeletedAt: timestamp("remote_deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    uniqueIndex("strava_inbox_user_activity_idx").on(t.userId, t.activityId),
    index("strava_inbox_user_state_idx").on(t.userId, t.state, t.startDate),
  ],
);
