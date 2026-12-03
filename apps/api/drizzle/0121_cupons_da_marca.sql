-- Cupons da própria marca (campanhas e promoções da MOVIVO), sem influenciador: o vínculo com
-- influenciador passa a ser opcional e o cupom ganha um nome interno ("Black Friday 2026").
ALTER TABLE "influencer_coupons" ALTER COLUMN "influencer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "influencer_coupons" ADD COLUMN "label" varchar(120);
