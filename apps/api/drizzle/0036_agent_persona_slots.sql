CREATE TYPE "public"."biological_sex" AS ENUM('MALE', 'FEMALE');--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "biological_sex" "biological_sex";--> statement-breakpoint
ALTER TABLE "agent_config" ADD COLUMN "target_sex" "biological_sex";--> statement-breakpoint
ALTER TABLE "agent_config" DISABLE TRIGGER USER;--> statement-breakpoint
UPDATE "agent_config" SET "target_sex" = 'MALE' WHERE "target_sex" IS NULL;--> statement-breakpoint
ALTER TABLE "agent_config" ENABLE TRIGGER USER;--> statement-breakpoint
ALTER TABLE "agent_config" ALTER COLUMN "target_sex" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "agent_config" DROP CONSTRAINT "agent_config_version_unique";--> statement-breakpoint
ALTER TABLE "agent_config" ADD CONSTRAINT "agent_config_version_unique" UNIQUE("target_sex","version");
