CREATE TYPE "public"."custom_hut_type" AS ENUM('hut', 'alm', 'biwak', 'gasthaus');--> statement-breakpoint
CREATE TYPE "public"."group_role" AS ENUM('owner', 'member');--> statement-breakpoint
CREATE TYPE "public"."hut_stay_kind" AS ENUM('overnight', 'stop');--> statement-breakpoint
CREATE TYPE "public"."job_state" AS ENUM('pending', 'running', 'done', 'failed');--> statement-breakpoint
CREATE TYPE "public"."participant_status" AS ENUM('invited', 'accepted', 'maybe', 'declined');--> statement-breakpoint
CREATE TYPE "public"."season" AS ENUM('summer', 'winter');--> statement-breakpoint
CREATE TYPE "public"."strava_inbox_state" AS ENUM('pending', 'accepted', 'ignored', 'imported');--> statement-breakpoint
CREATE TYPE "public"."tour_source" AS ENUM('manual', 'gpx', 'url', 'strava');--> statement-breakpoint
CREATE TYPE "public"."tour_status" AS ENUM('planned', 'done', 'aborted');--> statement-breakpoint
CREATE TYPE "public"."tour_visibility" AS ENUM('private', 'groups', 'all_users');--> statement-breakpoint
CREATE TYPE "public"."weather_source" AS ENUM('auto', 'manual');--> statement-breakpoint
CREATE TABLE "accounts" (
	"user_id" text NOT NULL,
	"type" text NOT NULL,
	"provider" text NOT NULL,
	"provider_account_id" text NOT NULL,
	"refresh_token" text,
	"access_token" text,
	"expires_at" integer,
	"token_type" text,
	"scope" text,
	"id_token" text,
	"session_state" text,
	CONSTRAINT "accounts_provider_provider_account_id_pk" PRIMARY KEY("provider","provider_account_id")
);
--> statement-breakpoint
CREATE TABLE "invites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"token_hash" text NOT NULL,
	"invited_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "sessions" (
	"session_token" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text,
	"email" text NOT NULL,
	"email_verified" timestamp with time zone,
	"image" text,
	"display_name" text,
	"is_admin" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "verification_tokens" (
	"identifier" text NOT NULL,
	"token" text NOT NULL,
	"expires" timestamp with time zone NOT NULL,
	CONSTRAINT "verification_tokens_identifier_token_pk" PRIMARY KEY("identifier","token")
);
--> statement-breakpoint
CREATE TABLE "group_members" (
	"group_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" "group_role" DEFAULT 'member' NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "group_members_group_id_user_id_pk" PRIMARY KEY("group_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "groups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"peak_osm_id" bigint,
	"peak_name" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"default_scale" text,
	"default_grade" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_checklist_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"text" text NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"assignee_id" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_difficulties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"scale" text NOT NULL,
	"grade" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_huts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"hut_ref" text NOT NULL,
	"kind" "hut_stay_kind" DEFAULT 'stop' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_participants" (
	"tour_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"status" "participant_status" DEFAULT 'invited' NOT NULL,
	"invited_by" text,
	"responded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_participants_tour_id_user_id_pk" PRIMARY KEY("tour_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "tour_peaks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"osm_id" bigint,
	"name" text NOT NULL,
	"ele" integer,
	"route_id" uuid,
	"route_text" text,
	"role" text,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_photos" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"uploaded_by" text,
	"blob_key" text NOT NULL,
	"thumb_key" text,
	"width" integer,
	"height" integer,
	"caption" text,
	"taken_at" timestamp with time zone,
	"location" geography(Point,4326),
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_shares" (
	"tour_id" uuid NOT NULL,
	"group_id" uuid NOT NULL,
	"shared_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_shares_tour_id_group_id_pk" PRIMARY KEY("tour_id","group_id")
);
--> statement-breakpoint
CREATE TABLE "tour_weather" (
	"tour_id" uuid PRIMARY KEY NOT NULL,
	"source" "weather_source" NOT NULL,
	"date" date,
	"lat" double precision,
	"lon" double precision,
	"elevation_m" integer,
	"temp_min" real,
	"temp_max" real,
	"temp_summit_time" real,
	"precipitation_mm" real,
	"snowfall_cm" real,
	"wind_max_kmh" real,
	"gusts_kmh" real,
	"cloud_cover_pct" smallint,
	"weather_code" smallint,
	"symbol" text,
	"freezing_level_m" integer,
	"note" text,
	"fetched_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tours" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"status" "tour_status" DEFAULT 'done' NOT NULL,
	"title" text NOT NULL,
	"date" date,
	"end_date" date,
	"started_at" timestamp with time zone,
	"type" text DEFAULT 'mountain_hike' NOT NULL,
	"distance_m" integer,
	"ascent_m" integer,
	"descent_m" integer,
	"duration_s" integer,
	"max_alt_m" integer,
	"track" geography(LineString,4326),
	"start_point" geography(Point,4326),
	"profile" jsonb,
	"gpx_key" text,
	"source" "tour_source" DEFAULT 'manual' NOT NULL,
	"source_url" text,
	"external_id" text,
	"notes" text,
	"rating" smallint,
	"visibility" "tour_visibility" DEFAULT 'private' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "wishlist" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"title" text NOT NULL,
	"peak_osm_id" bigint,
	"peak_name" text,
	"route_id" uuid,
	"type" text,
	"source_url" text,
	"notes" text,
	"priority" smallint,
	"tour_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hut_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hut_ref" text NOT NULL,
	"field" text NOT NULL,
	"value" jsonb,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hut_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"hut_ref" text NOT NULL,
	"date" date,
	"nights" smallint DEFAULT 0 NOT NULL,
	"kind" "hut_stay_kind" DEFAULT 'stop' NOT NULL,
	"season" "season",
	"winterraum" boolean DEFAULT false NOT NULL,
	"tour_id" uuid,
	"rating" smallint,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "huts_custom" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"lat" double precision NOT NULL,
	"lon" double precision NOT NULL,
	"ele" integer,
	"type" "custom_hut_type" DEFAULT 'hut' NOT NULL,
	"mountain_range" text,
	"website" text,
	"notes" text,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "strava_accounts" (
	"user_id" text PRIMARY KEY NOT NULL,
	"athlete_id" bigint NOT NULL,
	"access_token_enc" text NOT NULL,
	"refresh_token_enc" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"scope" text,
	"backfill_page" integer DEFAULT 1 NOT NULL,
	"backfill_done" boolean DEFAULT false NOT NULL,
	"connected_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "strava_accounts_athlete_id_unique" UNIQUE("athlete_id")
);
--> statement-breakpoint
CREATE TABLE "strava_inbox" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"activity_id" bigint NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"start_date" timestamp with time zone NOT NULL,
	"distance" real,
	"elev_gain" real,
	"moving_time" integer,
	"summary_polyline" text,
	"state" "strava_inbox_state" DEFAULT 'pending' NOT NULL,
	"tour_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"state" "job_state" DEFAULT 'pending' NOT NULL,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 5 NOT NULL,
	"last_error" text,
	"locked_at" timestamp with time zone,
	"dedupe_key" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"finished_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "accounts" ADD CONSTRAINT "accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invites" ADD CONSTRAINT "invites_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "group_members" ADD CONSTRAINT "group_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "groups" ADD CONSTRAINT "groups_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "routes" ADD CONSTRAINT "routes_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_checklist_items" ADD CONSTRAINT "tour_checklist_items_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_checklist_items" ADD CONSTRAINT "tour_checklist_items_assignee_id_users_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_difficulties" ADD CONSTRAINT "tour_difficulties_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_huts" ADD CONSTRAINT "tour_huts_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_participants" ADD CONSTRAINT "tour_participants_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_participants" ADD CONSTRAINT "tour_participants_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_participants" ADD CONSTRAINT "tour_participants_invited_by_users_id_fk" FOREIGN KEY ("invited_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_peaks" ADD CONSTRAINT "tour_peaks_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_peaks" ADD CONSTRAINT "tour_peaks_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_photos" ADD CONSTRAINT "tour_photos_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_photos" ADD CONSTRAINT "tour_photos_uploaded_by_users_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_shares" ADD CONSTRAINT "tour_shares_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_shares" ADD CONSTRAINT "tour_shares_group_id_groups_id_fk" FOREIGN KEY ("group_id") REFERENCES "public"."groups"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_shares" ADD CONSTRAINT "tour_shares_shared_by_users_id_fk" FOREIGN KEY ("shared_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_weather" ADD CONSTRAINT "tour_weather_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tours" ADD CONSTRAINT "tours_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist" ADD CONSTRAINT "wishlist_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist" ADD CONSTRAINT "wishlist_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wishlist" ADD CONSTRAINT "wishlist_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_overrides" ADD CONSTRAINT "hut_overrides_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_visits" ADD CONSTRAINT "hut_visits_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_visits" ADD CONSTRAINT "hut_visits_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "huts_custom" ADD CONSTRAINT "huts_custom_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strava_accounts" ADD CONSTRAINT "strava_accounts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strava_inbox" ADD CONSTRAINT "strava_inbox_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "strava_inbox" ADD CONSTRAINT "strava_inbox_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "invites_token_hash_idx" ON "invites" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "invites_email_idx" ON "invites" USING btree ("email");--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "group_members_user_idx" ON "group_members" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "routes_peak_idx" ON "routes" USING btree ("peak_osm_id");--> statement-breakpoint
CREATE UNIQUE INDEX "routes_peak_name_idx" ON "routes" USING btree ("peak_osm_id","peak_name","name");--> statement-breakpoint
CREATE INDEX "tour_checklist_items_tour_idx" ON "tour_checklist_items" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_difficulties_tour_idx" ON "tour_difficulties" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_difficulties_scale_grade_idx" ON "tour_difficulties" USING btree ("scale","grade");--> statement-breakpoint
CREATE INDEX "tour_huts_tour_idx" ON "tour_huts" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_huts_hut_idx" ON "tour_huts" USING btree ("hut_ref");--> statement-breakpoint
CREATE INDEX "tour_participants_user_idx" ON "tour_participants" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "tour_peaks_tour_idx" ON "tour_peaks" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_peaks_osm_idx" ON "tour_peaks" USING btree ("osm_id");--> statement-breakpoint
CREATE INDEX "tour_photos_tour_idx" ON "tour_photos" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_shares_group_idx" ON "tour_shares" USING btree ("group_id");--> statement-breakpoint
CREATE INDEX "tours_owner_idx" ON "tours" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "tours_date_idx" ON "tours" USING btree ("date");--> statement-breakpoint
CREATE UNIQUE INDEX "tours_owner_source_external_idx" ON "tours" USING btree ("owner_id","source","external_id");--> statement-breakpoint
CREATE INDEX "tours_track_gist" ON "tours" USING gist ("track");--> statement-breakpoint
CREATE INDEX "tours_start_point_gist" ON "tours" USING gist ("start_point");--> statement-breakpoint
CREATE INDEX "wishlist_user_idx" ON "wishlist" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hut_overrides_ref_field_idx" ON "hut_overrides" USING btree ("hut_ref","field");--> statement-breakpoint
CREATE INDEX "hut_visits_user_idx" ON "hut_visits" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "hut_visits_hut_idx" ON "hut_visits" USING btree ("hut_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "strava_inbox_user_activity_idx" ON "strava_inbox" USING btree ("user_id","activity_id");--> statement-breakpoint
CREATE INDEX "strava_inbox_user_state_idx" ON "strava_inbox" USING btree ("user_id","state","start_date");--> statement-breakpoint
CREATE INDEX "jobs_claim_idx" ON "jobs" USING btree ("state","run_after");--> statement-breakpoint
CREATE UNIQUE INDEX "jobs_dedupe_open_idx" ON "jobs" USING btree ("dedupe_key") WHERE "jobs"."state" in ('pending', 'running') and "jobs"."dedupe_key" is not null;