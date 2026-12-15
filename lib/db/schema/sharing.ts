/**
 * Teilen, Begleitung und Listen (v2).
 * Zugriffsregeln: `lib/authz.ts`; Abfragen: `lib/db/repos/{shares,companions,lists,share-links}.ts`.
 */
import { sql } from "drizzle-orm";
import { boolean, check, index, integer, pgTable, primaryKey, text, timestamp, uniqueIndex, uuid } from "drizzle-orm/pg-core";
import { users } from "./auth";
import { shareLinkKindEnum, tourVisibilityEnum } from "./enums";
import { hutVisits } from "./huts";
import { tours } from "./tours";

/** Freigabe einer Tour an einzelne App-Nutzer (nur lesen). */
export const tourUserShares = pgTable(
  "tour_user_shares",
  {
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tourId, t.userId] }), index("tour_user_shares_user_idx").on(t.userId)],
);

/**
 * Begleitung einer Tour: App-Nutzer (`user_id`, gibt Lesezugriff) ODER Freitext-Name (`name`),
 * genau eines davon ist gesetzt.
 */
export const tourCompanions = pgTable(
  "tour_companions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("tour_companions_tour_idx").on(t.tourId),
    index("tour_companions_user_idx").on(t.userId),
    uniqueIndex("tour_companions_tour_user_idx").on(t.tourId, t.userId).where(sql`${t.userId} is not null`),
    check("tour_companions_user_or_name", sql`num_nonnulls(${t.userId}, ${t.name}) = 1`),
  ],
);

/** Begleitung an einem Huettenbesuch (reine Information, gibt keinen Zugriff). Wie `tour_companions`. */
export const hutVisitCompanions = pgTable(
  "hut_visit_companions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    visitId: uuid("visit_id")
      .notNull()
      .references(() => hutVisits.id, { onDelete: "cascade" }),
    userId: text("user_id").references(() => users.id, { onDelete: "cascade" }),
    name: text("name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("hut_visit_companions_visit_idx").on(t.visitId),
    uniqueIndex("hut_visit_companions_visit_user_idx").on(t.visitId, t.userId).where(sql`${t.userId} is not null`),
    check("hut_visit_companions_user_or_name", sql`num_nonnulls(${t.userId}, ${t.name}) = 1`),
  ],
);

/** Tourenliste eines Nutzers (Name, Beschreibung, teilbar wie Touren). */
export const tourLists = pgTable(
  "tour_lists",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    visibility: tourVisibilityEnum("visibility").notNull().default("private"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [index("tour_lists_owner_idx").on(t.ownerId)],
);

/** Touren einer Liste (nur eigene Touren des Listen-Besitzers, geprueft im Repo). */
export const tourListItems = pgTable(
  "tour_list_items",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => tourLists.id, { onDelete: "cascade" }),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    sortOrder: integer("sort_order").notNull().default(0),
    addedAt: timestamp("added_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.tourId] }), index("tour_list_items_tour_idx").on(t.tourId)],
);

/** Freigabe einer Liste an einzelne App-Nutzer (gibt Lesezugriff auf Liste und enthaltene Touren). */
export const listUserShares = pgTable(
  "list_user_shares",
  {
    listId: uuid("list_id")
      .notNull()
      .references(() => tourLists.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.listId, t.userId] }), index("list_user_shares_user_idx").on(t.userId)],
);

/**
 * Geheimer Freigabe-Link fuer Aussenstehende (`/s/<token>`). In der DB steht nur der SHA-256 des
 * Tokens (hex); der Klartext existiert nur im Rueckgabewert von `createShareLink`.
 */
export const shareLinks = pgTable(
  "share_links",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: shareLinkKindEnum("kind").notNull(),
    tourId: uuid("tour_id").references(() => tours.id, { onDelete: "cascade" }),
    listId: uuid("list_id").references(() => tourLists.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    createdBy: text("created_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    showNotes: boolean("show_notes").notNull().default(true),
    showPhotos: boolean("show_photos").notNull().default(true),
    showCompanions: boolean("show_companions").notNull().default(false),
    allowGpx: boolean("allow_gpx").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("share_links_created_by_idx").on(t.createdBy),
    index("share_links_tour_idx").on(t.tourId),
    index("share_links_list_idx").on(t.listId),
    check(
      "share_links_target",
      sql`(${t.kind} = 'tour' and ${t.tourId} is not null and ${t.listId} is null) or (${t.kind} = 'list' and ${t.listId} is not null and ${t.tourId} is null)`,
    ),
  ],
);
