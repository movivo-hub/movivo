CREATE TABLE "protocol_guidances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"training_plan_id" uuid,
	"nutrition_plan_id" uuid,
	"concerns" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"message" text NOT NULL,
	"source_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'PENDING' NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_protocol_guidances_status" CHECK ("protocol_guidances"."status" in ('PENDING', 'SENT', 'SUPERSEDED')),
	CONSTRAINT "ck_protocol_guidances_message_length" CHECK (char_length("protocol_guidances"."message") BETWEEN 1 AND 2000),
	CONSTRAINT "ck_protocol_guidances_plan" CHECK ("protocol_guidances"."training_plan_id" IS NOT NULL OR "protocol_guidances"."nutrition_plan_id" IS NOT NULL)
);
--> statement-breakpoint
ALTER TABLE "protocol_guidances" ADD CONSTRAINT "protocol_guidances_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "protocol_guidances" ADD CONSTRAINT "protocol_guidances_training_plan_id_training_plans_id_fk" FOREIGN KEY ("training_plan_id") REFERENCES "public"."training_plans"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "protocol_guidances" ADD CONSTRAINT "protocol_guidances_nutrition_plan_id_nutrition_plans_id_fk" FOREIGN KEY ("nutrition_plan_id") REFERENCES "public"."nutrition_plans"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_protocol_guidances_user_status" ON "protocol_guidances" USING btree ("user_id","status");
--> statement-breakpoint
CREATE TABLE "knowledge_gaps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"query" varchar(200) NOT NULL,
	"concern" varchar(300) NOT NULL,
	"domain" varchar(16) NOT NULL,
	"origin" varchar(16) DEFAULT 'PROTOCOL' NOT NULL,
	"status" varchar(16) DEFAULT 'OPEN' NOT NULL,
	"occurrences" integer DEFAULT 1 NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"researched_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_knowledge_gaps_query" UNIQUE("query"),
	CONSTRAINT "ck_knowledge_gaps_domain" CHECK ("knowledge_gaps"."domain" in ('TRAINING', 'NUTRITION')),
	CONSTRAINT "ck_knowledge_gaps_origin" CHECK ("knowledge_gaps"."origin" in ('PROTOCOL', 'STAFF')),
	CONSTRAINT "ck_knowledge_gaps_status" CHECK ("knowledge_gaps"."status" in ('OPEN', 'RESEARCHED'))
);
--> statement-breakpoint
CREATE INDEX "idx_knowledge_gaps_status" ON "knowledge_gaps" USING btree ("status","occurrences");
--> statement-breakpoint
CREATE TABLE "knowledge_suggestions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_id" uuid,
	"source" varchar(16) DEFAULT 'PUBMED' NOT NULL,
	"external_id" varchar(32) NOT NULL,
	"title" varchar(500) NOT NULL,
	"authors" varchar(300) DEFAULT '' NOT NULL,
	"journal" varchar(300) DEFAULT '' NOT NULL,
	"year" integer,
	"publication_type" varchar(80) DEFAULT '' NOT NULL,
	"url" varchar(300) NOT NULL,
	"summary" text NOT NULL,
	"key_points" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(16) DEFAULT 'PENDING' NOT NULL,
	"document_id" uuid,
	"reviewed_by" uuid,
	"reviewed_at" timestamp with time zone,
	"review_note" varchar(500),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "uq_knowledge_suggestions_source" UNIQUE("source","external_id"),
	CONSTRAINT "ck_knowledge_suggestions_source" CHECK ("knowledge_suggestions"."source" in ('PUBMED')),
	CONSTRAINT "ck_knowledge_suggestions_status" CHECK ("knowledge_suggestions"."status" in ('PENDING', 'APPROVED', 'REJECTED')),
	CONSTRAINT "ck_knowledge_suggestions_summary_length" CHECK (char_length("knowledge_suggestions"."summary") BETWEEN 1 AND 3000)
);
--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_gap_id_knowledge_gaps_id_fk" FOREIGN KEY ("gap_id") REFERENCES "public"."knowledge_gaps"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_document_id_knowledge_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."knowledge_documents"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "knowledge_suggestions" ADD CONSTRAINT "knowledge_suggestions_reviewed_by_staff_id_fk" FOREIGN KEY ("reviewed_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_knowledge_suggestions_status" ON "knowledge_suggestions" USING btree ("status","created_at");
