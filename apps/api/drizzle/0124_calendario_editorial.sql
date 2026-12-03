-- Marketing → Calendário editorial: posts planejados por rede, perfis da marca, números mensais
-- de cada rede e biblioteca de mídia. A plataforma não publica sozinha nesta fase: o post é
-- publicado no app da rede e o link volta para cá.

CREATE TABLE "social_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"networks" text[] DEFAULT '{}'::text[] NOT NULL,
	"format" text DEFAULT 'FEED' NOT NULL,
	"status" text DEFAULT 'DRAFT' NOT NULL,
	"pillar" text,
	"scheduled_at" timestamp with time zone,
	"caption" text DEFAULT '' NOT NULL,
	"hashtags" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"assignee_id" uuid,
	"published_links" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_social_posts_status" CHECK ("status" IN ('IDEA', 'DRAFT', 'READY', 'PUBLISHED', 'CANCELED'))
);--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_assignee_id_staff_id_fk" FOREIGN KEY ("assignee_id") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_posts" ADD CONSTRAINT "social_posts_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_social_posts_scheduled" ON "social_posts" USING btree ("scheduled_at") WHERE "deleted_at" IS NULL;--> statement-breakpoint

CREATE TABLE "social_profiles" (
	"network" text PRIMARY KEY NOT NULL,
	"handle" text,
	"url" text,
	"notes" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
-- As 6 redes da MOVIVO já existem (sem conteúdo ainda); o @ e o link são preenchidos na tela.
INSERT INTO "social_profiles" ("network") VALUES
	('INSTAGRAM'), ('TIKTOK'), ('YOUTUBE'), ('LINKEDIN'), ('X'), ('GITHUB')
ON CONFLICT ("network") DO NOTHING;--> statement-breakpoint

CREATE TABLE "social_profile_metrics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"network" text NOT NULL,
	"month" date NOT NULL,
	"followers" integer,
	"reach" bigint,
	"engagement" bigint,
	"created_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_social_profile_metrics_month" UNIQUE ("network", "month")
);--> statement-breakpoint
ALTER TABLE "social_profile_metrics" ADD CONSTRAINT "social_profile_metrics_network_fk" FOREIGN KEY ("network") REFERENCES "public"."social_profiles"("network") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_profile_metrics" ADD CONSTRAINT "social_profile_metrics_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "social_media_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "ck_social_media_assets_size" CHECK ("size_bytes" > 0)
);--> statement-breakpoint
ALTER TABLE "social_media_assets" ADD CONSTRAINT "social_media_assets_uploaded_by_staff_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

-- Arquivo de marketing (não é dado pessoal): bytes sem cifra, apagados junto com a mídia.
CREATE TABLE "social_media_blobs" (
	"asset_id" uuid PRIMARY KEY NOT NULL,
	"payload" bytea NOT NULL
);--> statement-breakpoint
ALTER TABLE "social_media_blobs" ADD CONSTRAINT "social_media_blobs_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."social_media_assets"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "social_post_media" (
	"post_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "social_post_media_pk" PRIMARY KEY ("post_id", "asset_id")
);--> statement-breakpoint
ALTER TABLE "social_post_media" ADD CONSTRAINT "social_post_media_post_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."social_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "social_post_media" ADD CONSTRAINT "social_post_media_asset_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."social_media_assets"("id") ON DELETE cascade ON UPDATE no action;
