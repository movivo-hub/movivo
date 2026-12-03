CREATE TABLE "system_secrets" (
	"key" text PRIMARY KEY NOT NULL,
	"value_cipher" text NOT NULL,
	"last_test_ok" boolean,
	"last_test_message" text,
	"last_test_at" timestamp with time zone,
	"updated_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_system_secrets_key" CHECK ("key" ~ '^[A-Z][A-Z0-9_]{2,63}$'),
	CONSTRAINT "ck_system_secrets_cipher" CHECK ("value_cipher" LIKE 'movivo:health:text:v1:%')
);--> statement-breakpoint
ALTER TABLE "system_secrets" ADD CONSTRAINT "system_secrets_updated_by_staff_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."staff"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint

CREATE TABLE "system_secret_tests" (
	"key" text PRIMARY KEY NOT NULL,
	"ok" boolean NOT NULL,
	"message" text NOT NULL,
	"tested_at" timestamp with time zone DEFAULT now() NOT NULL
);
