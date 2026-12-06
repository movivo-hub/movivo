CREATE TABLE "subscription_cancellation_feedbacks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"subscription_id" uuid NOT NULL,
	"reason" varchar(24) NOT NULL,
	"details" text DEFAULT '' NOT NULL,
	"contact_ok" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_cancellation_feedbacks_reason" CHECK ("subscription_cancellation_feedbacks"."reason" in ('PRICE', 'NO_TIME', 'NO_RESULTS', 'HARD_TO_FOLLOW', 'INJURY', 'PREFERS_IN_PERSON', 'TAKING_A_BREAK', 'OTHER')),
	CONSTRAINT "ck_cancellation_feedbacks_details_length" CHECK (char_length("subscription_cancellation_feedbacks"."details") <= 500)
);
--> statement-breakpoint
ALTER TABLE "subscription_cancellation_feedbacks" ADD CONSTRAINT "subscription_cancellation_feedbacks_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "subscription_cancellation_feedbacks" ADD CONSTRAINT "subscription_cancellation_feedbacks_subscription_id_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."subscriptions"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "idx_cancellation_feedbacks_created_at" ON "subscription_cancellation_feedbacks" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "idx_cancellation_feedbacks_user" ON "subscription_cancellation_feedbacks" USING btree ("user_id");
