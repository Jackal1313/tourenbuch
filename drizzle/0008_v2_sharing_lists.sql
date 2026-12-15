-- v2: Ideen/gemachte Touren, Teilen an Nutzer, Begleitung, Listen, geheime Links, Import-Ereignisse.
-- Entfernt Gruppen, Teilnehmer, Wunschliste und Plan-Werte ohne Datenuebernahme (DB enthaelt noch keine
-- Nutzerdaten). Alte Enum-Werte werden vorsichtshalber umgeschrieben: planned -> idea,
-- aborted -> done + Flag aborted, Sichtbarkeit groups -> private.
ALTER TABLE "tours" ADD COLUMN "aborted" boolean DEFAULT false NOT NULL;--> statement-breakpoint
DROP TABLE "group_members" CASCADE;--> statement-breakpoint
DROP TABLE "groups" CASCADE;--> statement-breakpoint
DROP TABLE "tour_participants" CASCADE;--> statement-breakpoint
DROP TABLE "tour_shares" CASCADE;--> statement-breakpoint
DROP TABLE "wishlist" CASCADE;--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "status" SET DEFAULT 'done'::text;--> statement-breakpoint
UPDATE "tours" SET "aborted" = true, "status" = 'done' WHERE "status" = 'aborted';--> statement-breakpoint
UPDATE "tours" SET "status" = 'idea' WHERE "status" = 'planned';--> statement-breakpoint
DROP TYPE "public"."tour_status";--> statement-breakpoint
CREATE TYPE "public"."tour_status" AS ENUM('idea', 'done');--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "status" SET DEFAULT 'done'::"public"."tour_status";--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "status" SET DATA TYPE "public"."tour_status" USING "status"::"public"."tour_status";--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "visibility" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "visibility" SET DEFAULT 'private'::text;--> statement-breakpoint
UPDATE "tours" SET "visibility" = 'private' WHERE "visibility" = 'groups';--> statement-breakpoint
DROP TYPE "public"."tour_visibility";--> statement-breakpoint
CREATE TYPE "public"."tour_visibility" AS ENUM('private', 'all_users');--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "visibility" SET DEFAULT 'private'::"public"."tour_visibility";--> statement-breakpoint
ALTER TABLE "tours" ALTER COLUMN "visibility" SET DATA TYPE "public"."tour_visibility" USING "visibility"::"public"."tour_visibility";--> statement-breakpoint
ALTER TABLE "tours" DROP COLUMN "plan";--> statement-breakpoint
DROP TYPE "public"."group_role";--> statement-breakpoint
DROP TYPE "public"."participant_status";--> statement-breakpoint
CREATE TYPE "public"."share_link_kind" AS ENUM('tour', 'list');--> statement-breakpoint
CREATE TABLE "hut_visit_companions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"visit_id" uuid NOT NULL,
	"user_id" text,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hut_visit_companions_user_or_name" CHECK (num_nonnulls("hut_visit_companions"."user_id", "hut_visit_companions"."name") = 1)
);
--> statement-breakpoint
CREATE TABLE "list_user_shares" (
	"list_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "list_user_shares_list_id_user_id_pk" PRIMARY KEY("list_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "share_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "share_link_kind" NOT NULL,
	"tour_id" uuid,
	"list_id" uuid,
	"token_hash" text NOT NULL,
	"created_by" text NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"show_notes" boolean DEFAULT true NOT NULL,
	"show_photos" boolean DEFAULT true NOT NULL,
	"show_companions" boolean DEFAULT false NOT NULL,
	"allow_gpx" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "share_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "share_links_target" CHECK (("share_links"."kind" = 'tour' and "share_links"."tour_id" is not null and "share_links"."list_id" is null) or ("share_links"."kind" = 'list' and "share_links"."list_id" is not null and "share_links"."tour_id" is null))
);
--> statement-breakpoint
CREATE TABLE "tour_companions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tour_id" uuid NOT NULL,
	"user_id" text,
	"name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_companions_user_or_name" CHECK (num_nonnulls("tour_companions"."user_id", "tour_companions"."name") = 1)
);
--> statement-breakpoint
CREATE TABLE "tour_list_items" (
	"list_id" uuid NOT NULL,
	"tour_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"added_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_list_items_list_id_tour_id_pk" PRIMARY KEY("list_id","tour_id")
);
--> statement-breakpoint
CREATE TABLE "tour_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_id" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"visibility" "tour_visibility" DEFAULT 'private' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tour_user_shares" (
	"tour_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tour_user_shares_tour_id_user_id_pk" PRIMARY KEY("tour_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "import_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"site" text NOT NULL,
	"ok" boolean NOT NULL,
	"error_code" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hut_visit_companions" ADD CONSTRAINT "hut_visit_companions_visit_id_hut_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."hut_visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_visit_companions" ADD CONSTRAINT "hut_visit_companions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_user_shares" ADD CONSTRAINT "list_user_shares_list_id_tour_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."tour_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_user_shares" ADD CONSTRAINT "list_user_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "list_user_shares" ADD CONSTRAINT "list_user_shares_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_list_id_tour_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."tour_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "share_links" ADD CONSTRAINT "share_links_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_companions" ADD CONSTRAINT "tour_companions_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_companions" ADD CONSTRAINT "tour_companions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_list_items" ADD CONSTRAINT "tour_list_items_list_id_tour_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."tour_lists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_list_items" ADD CONSTRAINT "tour_list_items_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_lists" ADD CONSTRAINT "tour_lists_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_user_shares" ADD CONSTRAINT "tour_user_shares_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_user_shares" ADD CONSTRAINT "tour_user_shares_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tour_user_shares" ADD CONSTRAINT "tour_user_shares_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hut_visit_companions_visit_idx" ON "hut_visit_companions" USING btree ("visit_id");--> statement-breakpoint
CREATE UNIQUE INDEX "hut_visit_companions_visit_user_idx" ON "hut_visit_companions" USING btree ("visit_id","user_id") WHERE "hut_visit_companions"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "list_user_shares_user_idx" ON "list_user_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "share_links_created_by_idx" ON "share_links" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "share_links_tour_idx" ON "share_links" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "share_links_list_idx" ON "share_links" USING btree ("list_id");--> statement-breakpoint
CREATE INDEX "tour_companions_tour_idx" ON "tour_companions" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_companions_user_idx" ON "tour_companions" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tour_companions_tour_user_idx" ON "tour_companions" USING btree ("tour_id","user_id") WHERE "tour_companions"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "tour_list_items_tour_idx" ON "tour_list_items" USING btree ("tour_id");--> statement-breakpoint
CREATE INDEX "tour_lists_owner_idx" ON "tour_lists" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "tour_user_shares_user_idx" ON "tour_user_shares" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "import_events_at_idx" ON "import_events" USING btree ("at");--> statement-breakpoint
CREATE INDEX "import_events_site_at_idx" ON "import_events" USING btree ("site","at");