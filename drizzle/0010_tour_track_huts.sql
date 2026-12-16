CREATE TABLE "tour_track_huts" (
	"tour_id" uuid NOT NULL,
	"hut_ref" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "tour_track_huts_tour_id_hut_ref_pk" PRIMARY KEY("tour_id","hut_ref")
);
--> statement-breakpoint
ALTER TABLE "tours" ADD COLUMN "track_huts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tour_track_huts" ADD CONSTRAINT "tour_track_huts_tour_id_tours_id_fk" FOREIGN KEY ("tour_id") REFERENCES "public"."tours"("id") ON DELETE cascade ON UPDATE no action;