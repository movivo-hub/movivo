DROP INDEX IF EXISTS "idx_protocol_versions_protocol";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_coaching_sessions_user";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_workout_sessions_user_date";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_faq_entries_key";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_ai_guardrail_rules_key";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_ai_forbidden_topics_key";--> statement-breakpoint
DROP INDEX IF EXISTS "idx_exercise_catalog_entries_key";--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_conversations_created_at" ON "conversations" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_conversations_user_blocked" ON "conversations" USING btree ("user_id","created_at") WHERE "conversations"."validation_passed" = false;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_ai_jobs_created_at" ON "ai_jobs" USING btree ("created_at");