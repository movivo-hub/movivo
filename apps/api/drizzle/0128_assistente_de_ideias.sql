-- Marketing → Calendário editorial: assistente de ideias com histórico de conversas.
-- Duas origens: PANEL (Gemini, pelo painel) e CONNECTOR (Claude/ChatGPT pelo conector MCP).
-- O conector entra por OAuth 2.1: apps cadastrados (registro dinâmico) e autorizações dadas por
-- uma pessoa da equipe. Tokens só como hash SHA-256: o valor nunca fica no banco.

CREATE TABLE "mcp_oauth_clients" (
	"client_id" text PRIMARY KEY NOT NULL,
	"client_name" text NOT NULL,
	"redirect_uris" text[] NOT NULL,
	-- Só para clientes confidenciais (client_secret_post/basic). Público (PKCE puro) fica nulo.
	"client_secret_hash" char(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_mcp_oauth_clients_name" CHECK (char_length("client_name") BETWEEN 1 AND 120),
	CONSTRAINT "ck_mcp_oauth_clients_redirects" CHECK (cardinality("redirect_uris") BETWEEN 1 AND 10)
);--> statement-breakpoint

CREATE TABLE "mcp_oauth_grants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" text NOT NULL,
	"staff_id" uuid NOT NULL,
	"scope" text DEFAULT 'marketing' NOT NULL,
	"access_hash" char(64) NOT NULL,
	"access_expires_at" timestamp with time zone NOT NULL,
	"refresh_hash" char(64) NOT NULL,
	"refresh_expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "uq_mcp_oauth_grants_access" UNIQUE ("access_hash"),
	CONSTRAINT "uq_mcp_oauth_grants_refresh" UNIQUE ("refresh_hash"),
	CONSTRAINT "ck_mcp_oauth_grants_scope" CHECK ("scope" = 'marketing')
);--> statement-breakpoint
ALTER TABLE "mcp_oauth_grants" ADD CONSTRAINT "mcp_oauth_grants_client_fk" FOREIGN KEY ("client_id") REFERENCES "public"."mcp_oauth_clients"("client_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_oauth_grants" ADD CONSTRAINT "mcp_oauth_grants_staff_fk" FOREIGN KEY ("staff_id") REFERENCES "public"."staff"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_mcp_oauth_grants_staff" ON "mcp_oauth_grants" USING btree ("staff_id") WHERE "revoked_at" IS NULL;--> statement-breakpoint

CREATE TABLE "idea_chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"channel" text NOT NULL,
	"client_name" text,
	"grant_id" uuid,
	"created_by" uuid,
	"archived_at" timestamp with time zone,
	"last_message_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_idea_chats_channel" CHECK ("channel" IN ('PANEL', 'CONNECTOR')),
	CONSTRAINT "ck_idea_chats_title" CHECK (char_length("title") BETWEEN 1 AND 120)
);--> statement-breakpoint
ALTER TABLE "idea_chats" ADD CONSTRAINT "idea_chats_grant_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."mcp_oauth_grants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "idea_chats" ADD CONSTRAINT "idea_chats_created_by_staff_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_idea_chats_recent" ON "idea_chats" USING btree ("last_message_at" DESC);--> statement-breakpoint

CREATE TABLE "idea_chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_id" uuid NOT NULL,
	"role" text NOT NULL,
	"content" text NOT NULL,
	"ideas" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model" text,
	"failed" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_idea_chat_messages_role" CHECK ("role" IN ('USER', 'ASSISTANT', 'TOOL')),
	CONSTRAINT "ck_idea_chat_messages_content" CHECK (char_length("content") <= 20000)
);--> statement-breakpoint
ALTER TABLE "idea_chat_messages" ADD CONSTRAINT "idea_chat_messages_chat_fk" FOREIGN KEY ("chat_id") REFERENCES "public"."idea_chats"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_idea_chat_messages_chat" ON "idea_chat_messages" USING btree ("chat_id", "created_at");
