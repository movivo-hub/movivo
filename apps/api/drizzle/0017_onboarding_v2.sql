DELETE FROM "anamnesis_sessions";--> statement-breakpoint
ALTER TYPE "public"."consent_type" ADD VALUE 'AI_DISCLOSURE';--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_e164" varchar(20);--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_verified_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_code_hash" varchar(64);--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_code_expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_code_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_code_sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "phone_code_send_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "idx_anamnesis_sessions_phone_code" ON "anamnesis_sessions" USING btree ("phone_e164","phone_code_sent_at");