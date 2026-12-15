-- Korrekturen werden persoenlich: je Zeile ein Besitzer (user_id), Eindeutigkeit je (user_id, hut_ref, field).
-- Bestehende Zeilen: updated_by wird user_id; Zeilen ohne updated_by (Autor unbekannt) werden geloescht.
DROP INDEX "hut_overrides_ref_field_idx";--> statement-breakpoint
ALTER TABLE "hut_overrides" ADD COLUMN "user_id" text;--> statement-breakpoint
UPDATE "hut_overrides" SET "user_id" = "updated_by";--> statement-breakpoint
DELETE FROM "hut_overrides" WHERE "user_id" IS NULL;--> statement-breakpoint
ALTER TABLE "hut_overrides" ALTER COLUMN "user_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "hut_overrides" ADD CONSTRAINT "hut_overrides_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hut_overrides" DROP CONSTRAINT "hut_overrides_updated_by_users_id_fk";--> statement-breakpoint
ALTER TABLE "hut_overrides" DROP COLUMN "updated_by";--> statement-breakpoint
CREATE UNIQUE INDEX "hut_overrides_user_ref_field_idx" ON "hut_overrides" USING btree ("user_id","hut_ref","field");
