CREATE TABLE "hut_comments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hut_ref" text NOT NULL,
	"user_id" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hut_patches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hut_ref" text NOT NULL,
	"field" text NOT NULL,
	"value" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "hut_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hut_ref" text NOT NULL,
	"user_id" text NOT NULL,
	"field" text NOT NULL,
	"value" jsonb NOT NULL,
	"old_value" jsonb,
	"reason" text,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "hut_comments" ADD CONSTRAINT "hut_comments_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_suggestions" ADD CONSTRAINT "hut_suggestions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_suggestions" ADD CONSTRAINT "hut_suggestions_decided_by_users_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hut_comments_ref_idx" ON "hut_comments" USING btree ("hut_ref","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "hut_patches_ref_field_idx" ON "hut_patches" USING btree ("hut_ref","field");--> statement-breakpoint
CREATE INDEX "hut_suggestions_status_idx" ON "hut_suggestions" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "hut_suggestions_ref_idx" ON "hut_suggestions" USING btree ("hut_ref");--> statement-breakpoint
-- Bisherige persoenliche Korrekturen (ausser Notiz) werden Vorschlaege an den Admin und danach entfernt.
INSERT INTO "hut_suggestions" ("hut_ref", "user_id", "field", "value", "reason")
SELECT "hut_ref", "user_id", "field", "value", 'Uebernommen aus frueherer persoenlicher Korrektur' FROM "hut_overrides" WHERE "field" <> 'notes' AND "value" IS NOT NULL;--> statement-breakpoint
DELETE FROM "hut_overrides" WHERE "field" <> 'notes';
