ALTER TABLE "users" ADD COLUMN "coach_paused_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "conversation_read_at" timestamp with time zone;
--> statement-breakpoint
UPDATE "users" SET "conversation_read_at" = now() WHERE "conversation_read_at" IS NULL;
