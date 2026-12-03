-- Marketing → Influenciadores: cadastro, cupons (e seus usos no checkout), contratos com
-- entregas, comissões pagas e e-mails enviados pela plataforma. Mais o código do link de
-- afiliado e o cupom do link no primeiro toque do cadastro.
ALTER TABLE "anamnesis_sessions" ADD COLUMN "referral_code" varchar(40);--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "coupon_code" varchar(24);--> statement-breakpoint
CREATE INDEX "idx_anamnesis_sessions_referral_code" ON "anamnesis_sessions" USING btree ("referral_code") WHERE "referral_code" IS NOT NULL;--> statement-breakpoint
CREATE TABLE "influencers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"email" varchar(200),
	"phone" varchar(30),
	"status" varchar(20) DEFAULT 'PROSPECT' NOT NULL,
	"referral_code" varchar(40) NOT NULL,
	"default_commission_bps" integer DEFAULT 0 NOT NULL,
	"social_profiles" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"niche" varchar(120),
	"city" varchar(120),
	"pix_key" varchar(140),
	"tax_id" varchar(20),
	"notes" text,
	"archived_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_influencers_status" CHECK ("status" in ('PROSPECT', 'NEGOTIATING', 'ACTIVE', 'PAUSED', 'ENDED')),
	CONSTRAINT "ck_influencers_commission" CHECK ("default_commission_bps" BETWEEN 0 AND 10000)
);--> statement-breakpoint
ALTER TABLE "influencers" ADD CONSTRAINT "influencers_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_influencers_referral_code" ON "influencers" USING btree ("referral_code");--> statement-breakpoint
CREATE TABLE "influencer_coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"influencer_id" uuid NOT NULL,
	"code" varchar(24) NOT NULL,
	"discount_type" varchar(10) NOT NULL,
	"discount_value" integer NOT NULL,
	"applies_to" varchar(16) NOT NULL,
	"plans" jsonb,
	"starts_on" date,
	"ends_on" date,
	"max_redemptions" integer,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_influencer_coupons_type" CHECK ("discount_type" in ('PERCENT', 'FIXED')),
	CONSTRAINT "ck_influencer_coupons_applies" CHECK ("applies_to" in ('FULL_CONTRACT', 'FIRST_CHARGE')),
	CONSTRAINT "ck_influencer_coupons_value" CHECK ("discount_value" > 0 AND ("discount_type" <> 'PERCENT' OR "discount_value" <= 9000))
);--> statement-breakpoint
ALTER TABLE "influencer_coupons" ADD CONSTRAINT "influencer_coupons_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_coupons" ADD CONSTRAINT "influencer_coupons_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_influencer_coupons_code" ON "influencer_coupons" USING btree ("code");--> statement-breakpoint
CREATE INDEX "idx_influencer_coupons_influencer" ON "influencer_coupons" USING btree ("influencer_id");--> statement-breakpoint
CREATE TABLE "coupon_redemptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"coupon_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"plan" varchar(16) NOT NULL,
	"applies_to" varchar(16) NOT NULL,
	"list_total_cents" integer NOT NULL,
	"list_monthly_cents" integer NOT NULL,
	"discount_cents" integer NOT NULL,
	"redeemed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"restored_at" timestamp with time zone,
	"removed_at" timestamp with time zone
);--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_influencer_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."influencer_coupons"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "uq_coupon_redemptions_active_subscription" ON "coupon_redemptions" USING btree ("subscription_id") WHERE "removed_at" IS NULL;--> statement-breakpoint
CREATE INDEX "idx_coupon_redemptions_coupon" ON "coupon_redemptions" USING btree ("coupon_id");--> statement-breakpoint
CREATE INDEX "idx_coupon_redemptions_user" ON "coupon_redemptions" USING btree ("user_id");--> statement-breakpoint
CREATE TABLE "influencer_contracts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"influencer_id" uuid NOT NULL,
	"title" text NOT NULL,
	"status" varchar(20) DEFAULT 'DRAFT' NOT NULL,
	"starts_on" date NOT NULL,
	"ends_on" date,
	"commission_bps" integer,
	"fixed_fee_cents" integer DEFAULT 0 NOT NULL,
	"payment_terms" text,
	"document_url" varchar(500),
	"deliverables" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_influencer_contracts_status" CHECK ("status" in ('DRAFT', 'AWAITING_SIGNATURE', 'ACTIVE', 'ENDED', 'CANCELED')),
	CONSTRAINT "ck_influencer_contracts_commission" CHECK ("commission_bps" IS NULL OR "commission_bps" BETWEEN 0 AND 10000),
	CONSTRAINT "ck_influencer_contracts_period" CHECK ("ends_on" IS NULL OR "ends_on" >= "starts_on")
);--> statement-breakpoint
ALTER TABLE "influencer_contracts" ADD CONSTRAINT "influencer_contracts_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_contracts" ADD CONSTRAINT "influencer_contracts_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_influencer_contracts_influencer" ON "influencer_contracts" USING btree ("influencer_id");--> statement-breakpoint
CREATE TABLE "influencer_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"influencer_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"amount_cents" integer NOT NULL,
	"status" varchar(10) DEFAULT 'PENDING' NOT NULL,
	"paid_on" date,
	"reference" varchar(200),
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_influencer_payouts_status" CHECK ("status" in ('PENDING', 'PAID')),
	CONSTRAINT "ck_influencer_payouts_amount" CHECK ("amount_cents" > 0)
);--> statement-breakpoint
ALTER TABLE "influencer_payouts" ADD CONSTRAINT "influencer_payouts_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_payouts" ADD CONSTRAINT "influencer_payouts_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_influencer_payouts_influencer" ON "influencer_payouts" USING btree ("influencer_id");--> statement-breakpoint
CREATE TABLE "influencer_emails" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"influencer_id" uuid NOT NULL,
	"to_email" varchar(200) NOT NULL,
	"subject" varchar(200) NOT NULL,
	"body" text NOT NULL,
	"status" varchar(10) NOT NULL,
	"provider_message_id" varchar(120),
	"error" text,
	"sent_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_influencer_emails_status" CHECK ("status" in ('SENT', 'FAILED'))
);--> statement-breakpoint
ALTER TABLE "influencer_emails" ADD CONSTRAINT "influencer_emails_influencer_id_influencers_id_fk" FOREIGN KEY ("influencer_id") REFERENCES "public"."influencers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influencer_emails" ADD CONSTRAINT "influencer_emails_sent_by_staff_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_influencer_emails_influencer" ON "influencer_emails" USING btree ("influencer_id");
