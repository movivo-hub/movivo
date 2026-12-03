-- Calendário editorial: as redes passam a ser cadastráveis na tela (Threads, Telegram...).
-- Cada perfil ganha nome, logo, limite de caracteres e ordem; remover uma rede só a esconde
-- (os posts antigos continuam com nome e logo). O GitHub sai: o da MOVIVO é corporativo
-- (repositórios internos), não rede de conteúdo.

ALTER TABLE "social_profiles" ADD COLUMN "name" text;--> statement-breakpoint
ALTER TABLE "social_profiles" ADD COLUMN "icon" text DEFAULT 'GENERIC' NOT NULL;--> statement-breakpoint
ALTER TABLE "social_profiles" ADD COLUMN "caption_limit" integer DEFAULT 2200 NOT NULL;--> statement-breakpoint
ALTER TABLE "social_profiles" ADD COLUMN "position" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "social_profiles" ADD COLUMN "archived_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "social_profiles" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint

UPDATE "social_profiles" SET "name" = v.name, "icon" = v.icon, "caption_limit" = v.caption_limit, "position" = v.position
FROM (VALUES
	('INSTAGRAM', 'Instagram', 'INSTAGRAM', 2200, 1),
	('TIKTOK', 'TikTok', 'TIKTOK', 4000, 2),
	('YOUTUBE', 'YouTube', 'YOUTUBE', 5000, 3),
	('LINKEDIN', 'LinkedIn', 'LINKEDIN', 3000, 4),
	('X', 'X (Twitter)', 'X', 280, 5),
	('GITHUB', 'GitHub', 'GITHUB', 10000, 6)
) AS v(network, name, icon, caption_limit, position)
WHERE "social_profiles"."network" = v.network;--> statement-breakpoint
UPDATE "social_profiles" SET "name" = "network" WHERE "name" IS NULL;--> statement-breakpoint
ALTER TABLE "social_profiles" ALTER COLUMN "name" SET NOT NULL;--> statement-breakpoint

-- GitHub: tira dos posts e apaga o perfil (os números dele vão junto, em cascata).
UPDATE "social_posts" SET "networks" = array_remove("networks", 'GITHUB') WHERE 'GITHUB' = ANY("networks");--> statement-breakpoint
UPDATE "social_posts" SET "published_links" = "published_links" - 'GITHUB' WHERE "published_links" ? 'GITHUB';--> statement-breakpoint
UPDATE "social_posts" SET "format" = 'OUTRO' WHERE "format" = 'RELEASE';--> statement-breakpoint
DELETE FROM "social_profiles" WHERE "network" = 'GITHUB';
