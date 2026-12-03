-- Excluir cupom: cupom nunca usado é apagado; cupom que já teve uso fica marcado como excluído
-- (some da lista e do checkout, mas o histórico de vendas e comissões continua conferível).
-- O código de um cupom excluído volta a ficar livre para um cupom novo.
ALTER TABLE "influencer_coupons" ADD COLUMN "deleted_at" timestamp with time zone;--> statement-breakpoint
DROP INDEX IF EXISTS "uq_influencer_coupons_code";--> statement-breakpoint
CREATE UNIQUE INDEX "uq_influencer_coupons_code" ON "influencer_coupons" USING btree ("code") WHERE "deleted_at" IS NULL;
