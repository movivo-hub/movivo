ALTER TABLE "influencer_coupons" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
DROP INDEX IF EXISTS "uq_influencer_coupons_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_influencer_coupons_code" ON "influencer_coupons" USING btree ("code") WHERE "deleted_at" IS NULL;
