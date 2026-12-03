ALTER TABLE "training_plans" ADD COLUMN "delivered_version" integer;--> statement-breakpoint
ALTER TABLE "nutrition_plans" ADD COLUMN "delivered_version" integer;--> statement-breakpoint
UPDATE "training_plans" SET "delivered_version" = "version" WHERE "status" IN ('ACTIVE', 'SUPERSEDED');--> statement-breakpoint
UPDATE "nutrition_plans" SET "delivered_version" = "version" WHERE "status" IN ('ACTIVE', 'SUPERSEDED');--> statement-breakpoint
CREATE UNIQUE INDEX "uq_training_plans_user_delivered_version" ON "training_plans" USING btree ("user_id","delivered_version") WHERE "training_plans"."delivered_version" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_nutrition_plans_user_delivered_version" ON "nutrition_plans" USING btree ("user_id","delivered_version") WHERE "nutrition_plans"."delivered_version" IS NOT NULL;
