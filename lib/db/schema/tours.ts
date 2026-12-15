/**
 * Touren und alles, was direkt an einer Tour haengt.
 * Zugriffsregeln: `lib/authz.ts`; Abfragen: `lib/db/repos/tours.ts`.
 */
import {
  bigint,
  boolean,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  smallint,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { DifficultyScale, ElevationProfile, HutRef, PeakRouteRole, PlanSnapshot, TourType, WeatherSymbol } from "../../types";
import { geographyLineString, geographyPoint } from "../postgis";
import { users } from "./auth";
import {
  hutStayKindEnum,
  participantStatusEnum,
  tourSourceEnum,
  tourStatusEnum,
  tourVisibilityEnum,
  weatherSourceEnum,
} from "./enums";
import { groups } from "./groups";

export const tours = pgTable(
  "tours",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ownerId: text("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: tourStatusEnum("status").notNull().default("done"),
    title: text("title").notNull(),
    /** Tourtag (Start). */
    date: date("date", { mode: "string" }),
    /** Letzter Tag bei Mehrtagestouren (Huettenuebernachtungen). */
    endDate: date("end_date", { mode: "string" }),
    /** Startzeitpunkt aus GPX/Strava (fuer Wetter zur Gipfelzeit). */
    startedAt: timestamp("started_at", { withTimezone: true }),
    type: text("type").$type<TourType>().notNull().default("mountain_hike"),
    distanceM: integer("distance_m"),
    ascentM: integer("ascent_m"),
    descentM: integer("descent_m"),
    durationS: integer("duration_s"),
    maxAltM: integer("max_alt_m"),
    /** Vereinfachter Track (Douglas-Peucker ~10 m). Original-GPX liegt gzip im Blob-Speicher (`gpx_key`). */
    track: geographyLineString("track"),
    startPoint: geographyPoint("start_point"),
    profile: jsonb("profile").$type<ElevationProfile>(),
    gpxKey: text("gpx_key"),
    source: tourSourceEnum("source").notNull().default("manual"),
    sourceUrl: text("source_url"),
    /** ID in der Quelle (Strava-Aktivitaet, komoot-Tour, ...); eindeutig je Besitzer + Quelle. */
    externalId: text("external_id"),
    notes: text("notes"),
    /** 1–5 Sterne. */
    rating: smallint("rating"),
    visibility: tourVisibilityEnum("visibility").notNull().default("private"),
    /** Plan-Werte, eingefroren beim Markieren als "gemacht" (Plan vs. Ist). */
    plan: jsonb("plan").$type<PlanSnapshot>(),
    /** Nutzer hat die Huettenvorschlaege am Track abgelehnt ("Keine davon"); Vorschlagskarte bleibt dauerhaft aus. */
    hutSuggestionsDismissed: boolean("hut_suggestions_dismissed").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow()
      .$onUpdate(() => new Date()),
  },
  (t) => [
    index("tours_owner_idx").on(t.ownerId),
    index("tours_date_idx").on(t.date),
    uniqueIndex("tours_owner_source_external_idx").on(t.ownerId, t.source, t.externalId),
    index("tours_track_gist").using("gist", t.track),
    index("tours_start_point_gist").using("gist", t.startPoint),
  ],
);

/** Schwierigkeiten (mehrere Skalen pro Tour, z. B. Hochtour + WI-Passage). Siehe `lib/difficulty.ts`. */
export const tourDifficulties = pgTable(
  "tour_difficulties",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    scale: text("scale").$type<DifficultyScale>().notNull(),
    grade: text("grade").notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("tour_difficulties_tour_idx").on(t.tourId), index("tour_difficulties_scale_grade_idx").on(t.scale, t.grade)],
);

/** Gemeinsamer Routenkatalog fuer Autocomplete (waechst aus Eingaben aller Nutzer). */
export const routes = pgTable(
  "routes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    peakOsmId: bigint("peak_osm_id", { mode: "number" }),
    peakName: text("peak_name").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    defaultScale: text("default_scale").$type<DifficultyScale>(),
    defaultGrade: text("default_grade"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("routes_peak_idx").on(t.peakOsmId),
    uniqueIndex("routes_peak_name_idx").on(t.peakOsmId, t.peakName, t.name),
  ],
);

export const tourPeaks = pgTable(
  "tour_peaks",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    /** OSM-Node-ID aus `data/peaks.json.gz`; null bei frei eingegebenem Gipfel. */
    osmId: bigint("osm_id", { mode: "number" }),
    name: text("name").notNull(),
    ele: integer("ele"),
    routeId: uuid("route_id").references(() => routes.id, { onDelete: "set null" }),
    routeText: text("route_text"),
    /** Aufstieg/Abstieg, wenn Routen getrennt erfasst werden. */
    role: text("role").$type<PeakRouteRole>(),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("tour_peaks_tour_idx").on(t.tourId), index("tour_peaks_osm_idx").on(t.osmId)],
);

/** Wetter am Tourtag, eine Zeile pro Tour. Manuelle Werte (`source = manual`) nie automatisch ueberschreiben. */
export const tourWeather = pgTable("tour_weather", {
  tourId: uuid("tour_id")
    .primaryKey()
    .references(() => tours.id, { onDelete: "cascade" }),
  source: weatherSourceEnum("source").notNull(),
  date: date("date", { mode: "string" }),
  lat: doublePrecision("lat"),
  lon: doublePrecision("lon"),
  elevationM: integer("elevation_m"),
  tempMin: real("temp_min"),
  tempMax: real("temp_max"),
  tempSummitTime: real("temp_summit_time"),
  precipitationMm: real("precipitation_mm"),
  snowfallCm: real("snowfall_cm"),
  windMaxKmh: real("wind_max_kmh"),
  gustsKmh: real("gusts_kmh"),
  cloudCoverPct: smallint("cloud_cover_pct"),
  /** WMO-Wettercode (Open-Meteo). */
  weatherCode: smallint("weather_code"),
  /** Manuell gewaehltes Symbol (oder aus weather_code abgeleitet). */
  symbol: text("symbol").$type<WeatherSymbol>(),
  freezingLevelM: integer("freezing_level_m"),
  note: text("note"),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
});

/** Freigabe einer Tour an eine Gruppe (wirksam bei visibility = 'groups'). */
export const tourShares = pgTable(
  "tour_shares",
  {
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    groupId: uuid("group_id")
      .notNull()
      .references(() => groups.id, { onDelete: "cascade" }),
    sharedBy: text("shared_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tourId, t.groupId] }), index("tour_shares_group_idx").on(t.groupId)],
);

/** Teilnehmer (geplante und gemachte Touren) mit Zu-/Absage. Teilnehmer sehen die Tour immer. */
export const tourParticipants = pgTable(
  "tour_participants",
  {
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: participantStatusEnum("status").notNull().default("invited"),
    invitedBy: text("invited_by").references(() => users.id, { onDelete: "set null" }),
    respondedAt: timestamp("responded_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tourId, t.userId] }), index("tour_participants_user_idx").on(t.userId)],
);

export const tourPhotos = pgTable(
  "tour_photos",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    uploadedBy: text("uploaded_by").references(() => users.id, { onDelete: "set null" }),
    /** Schluessel im BlobStore (`lib/storage/`), WebP ~1600 px. */
    blobKey: text("blob_key").notNull(),
    thumbKey: text("thumb_key"),
    width: integer("width"),
    height: integer("height"),
    caption: text("caption"),
    takenAt: timestamp("taken_at", { withTimezone: true }),
    location: geographyPoint("location"),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tour_photos_tour_idx").on(t.tourId)],
);

/** Packliste je Tour. */
export const tourChecklistItems = pgTable(
  "tour_checklist_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    text: text("text").notNull(),
    done: boolean("done").notNull().default(false),
    assigneeId: text("assignee_id").references(() => users.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").notNull().default(0),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("tour_checklist_items_tour_idx").on(t.tourId)],
);

/** Huetten einer Tour (Einkehr unterwegs oder Uebernachtung bei Mehrtagestour). */
export const tourHuts = pgTable(
  "tour_huts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    tourId: uuid("tour_id")
      .notNull()
      .references(() => tours.id, { onDelete: "cascade" }),
    hutRef: text("hut_ref").$type<HutRef>().notNull(),
    kind: hutStayKindEnum("kind").notNull().default("stop"),
    sortOrder: integer("sort_order").notNull().default(0),
  },
  (t) => [index("tour_huts_tour_idx").on(t.tourId), index("tour_huts_hut_idx").on(t.hutRef)],
);

/** Wunschliste (Gipfel/Routen/Touren, die man machen moechte). */
export const wishlist = pgTable(
  "wishlist",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    peakOsmId: bigint("peak_osm_id", { mode: "number" }),
    peakName: text("peak_name"),
    routeId: uuid("route_id").references(() => routes.id, { onDelete: "set null" }),
    type: text("type").$type<TourType>(),
    /** Freitext-Route (ohne Katalogeintrag). */
    routeText: text("route_text"),
    sourceUrl: text("source_url"),
    notes: text("notes"),
    priority: smallint("priority"),
    /** Wenn daraus eine (geplante) Tour wurde. */
    tourId: uuid("tour_id").references(() => tours.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("wishlist_user_idx").on(t.userId)],
);
