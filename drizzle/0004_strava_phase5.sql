ALTER TABLE "strava_accounts" ADD COLUMN "reauth_required" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "strava_inbox" ADD COLUMN "import_error" text;--> statement-breakpoint
ALTER TABLE "strava_inbox" ADD COLUMN "remote_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "strava_inbox" ADD COLUMN "remote_deleted_at" timestamp with time zone;