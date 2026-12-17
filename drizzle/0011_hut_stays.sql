CREATE TABLE "hut_stay_dismissals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"hut_ref" text NOT NULL,
	"date" date NOT NULL,
	"kind" "hut_stay_kind" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "at_start" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "at_end" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "dist_m" integer;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "dwell_s" integer;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "first_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD COLUMN "last_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "hut_stay_dismissals" ADD CONSTRAINT "hut_stay_dismissals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "hut_stay_dismissals_user_ref_date_kind_idx" ON "hut_stay_dismissals" USING btree ("user_id","hut_ref","date","kind");