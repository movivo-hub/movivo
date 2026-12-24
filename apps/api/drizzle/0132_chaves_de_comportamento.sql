CREATE TABLE "behavior_flags" (
	"key" varchar(40) PRIMARY KEY NOT NULL,
	"value" varchar(16) NOT NULL,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_behavior_flags_key" CHECK ("behavior_flags"."key" in ('conversationQuality', 'conversationContext', 'conversationEngine')),
	CONSTRAINT "ck_behavior_flags_value" CHECK (
		("behavior_flags"."key" = 'conversationQuality' AND "behavior_flags"."value" in ('legacy', 'v2'))
		OR ("behavior_flags"."key" = 'conversationContext' AND "behavior_flags"."value" in ('legacy', 'turns'))
		OR ("behavior_flags"."key" = 'conversationEngine' AND "behavior_flags"."value" in ('routes', 'agent'))
	)
);--> statement-breakpoint
ALTER TABLE "behavior_flags" ADD CONSTRAINT "behavior_flags_updated_by_staff_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
INSERT INTO "behavior_flags" ("key", "value") VALUES
	('conversationQuality', 'legacy'),
	('conversationContext', 'legacy'),
	('conversationEngine', 'routes')
ON CONFLICT ("key") DO NOTHING;
