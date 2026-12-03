ALTER TABLE "influencer_coupons" ALTER COLUMN "influencer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "influencer_coupons" ADD COLUMN "label" varchar(120);
