-- Provas do aluno (anamnese, WhatsApp ou equipe), avaliação de viabilidade da meta, protocolo de
-- suplementação da prova (na fila do nutricionista, liberado sozinho em 24 h) e os testes desse
-- protocolo nos treinos. Nova ação de coaching: PUBLISH_RACE_FUELING.

CREATE TABLE "student_races" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"status" varchar(16) DEFAULT 'ACTIVE' NOT NULL,
	"priority" varchar(1) DEFAULT 'A' NOT NULL,
	"source" varchar(16) NOT NULL,
	"kind" varchar(24) NOT NULL,
	"race_date" date NOT NULL,
	"distance_meters" integer NOT NULL,
	"goal_type" varchar(8) NOT NULL,
	"details" jsonb NOT NULL,
	"reference" jsonb,
	"assessment" jsonb,
	"classification" varchar(16),
	"recommended_target_seconds" integer,
	"result_seconds" integer,
	"calibration_session_id" uuid,
	"calibration_reminded_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_student_races_status" CHECK ("student_races"."status" in ('ACTIVE', 'COMPLETED', 'CANCELED')),
	CONSTRAINT "ck_student_races_priority" CHECK ("student_races"."priority" in ('A', 'B', 'C')),
	CONSTRAINT "ck_student_races_source" CHECK ("student_races"."source" in ('ANAMNESIS', 'WHATSAPP', 'STAFF')),
	CONSTRAINT "ck_student_races_kind" CHECK ("student_races"."kind" in ('ROAD_RUN', 'TRAIL_RUN', 'HYROX', 'OTHER_ENDURANCE')),
	CONSTRAINT "ck_student_races_goal_type" CHECK ("student_races"."goal_type" in ('FINISH', 'TIME')),
	CONSTRAINT "ck_student_races_classification" CHECK ("student_races"."classification" in ('PROBABLE', 'POSSIBLE', 'IMPROBABLE', 'INCOMPATIBLE', 'UNKNOWN'))
);
--> statement-breakpoint
CREATE TABLE "race_fueling_protocols" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"race_id" uuid NOT NULL,
	"version" smallint NOT NULL,
	"stage" varchar(8) NOT NULL,
	"status" varchar(16) NOT NULL,
	"limits" jsonb NOT NULL,
	"protocol" jsonb NOT NULL,
	"clinical" boolean DEFAULT false NOT NULL,
	"exception_case_id" uuid,
	"release_at" timestamp with time zone,
	"released_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_race_fueling_protocols_status" CHECK ("race_fueling_protocols"."status" in ('PENDING_REVIEW', 'ACTIVE', 'SUPERSEDED', 'REJECTED')),
	CONSTRAINT "ck_race_fueling_protocols_stage" CHECK ("race_fueling_protocols"."stage" in ('INITIAL', 'FINAL'))
);
--> statement-breakpoint
CREATE TABLE "fueling_trials" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"race_id" uuid NOT NULL,
	"protocol_id" uuid NOT NULL,
	"stage" smallint NOT NULL,
	"focus" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'PLANNED' NOT NULL,
	"plan" jsonb NOT NULL,
	"scheduled_session_id" uuid,
	"scheduled_on" date,
	"execution_id" uuid,
	"feedback" jsonb,
	"adjustment" varchar(600),
	"reminded_at" timestamp with time zone,
	"feedback_requested_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_fueling_trials_focus" CHECK ("fueling_trials"."focus" in ('TOLERANCE', 'TARGET', 'ERGOGENIC', 'REHEARSAL')),
	CONSTRAINT "ck_fueling_trials_status" CHECK ("fueling_trials"."status" in ('PLANNED', 'DONE', 'SKIPPED'))
);
--> statement-breakpoint
ALTER TABLE "coaching_proposals" DROP CONSTRAINT "ck_coaching_proposals_action";
--> statement-breakpoint
ALTER TABLE "fueling_trials" ADD CONSTRAINT "fueling_trials_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "fueling_trials" ADD CONSTRAINT "fueling_trials_race_id_student_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."student_races"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "fueling_trials" ADD CONSTRAINT "fueling_trials_protocol_id_race_fueling_protocols_id_fk" FOREIGN KEY ("protocol_id") REFERENCES "public"."race_fueling_protocols"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "fueling_trials" ADD CONSTRAINT "fueling_trials_scheduled_session_id_scheduled_sessions_id_fk" FOREIGN KEY ("scheduled_session_id") REFERENCES "public"."scheduled_sessions"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "fueling_trials" ADD CONSTRAINT "fueling_trials_execution_id_session_executions_id_fk" FOREIGN KEY ("execution_id") REFERENCES "public"."session_executions"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "race_fueling_protocols" ADD CONSTRAINT "race_fueling_protocols_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "race_fueling_protocols" ADD CONSTRAINT "race_fueling_protocols_race_id_student_races_id_fk" FOREIGN KEY ("race_id") REFERENCES "public"."student_races"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "race_fueling_protocols" ADD CONSTRAINT "race_fueling_protocols_exception_case_id_exception_cases_id_fk" FOREIGN KEY ("exception_case_id") REFERENCES "public"."exception_cases"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "student_races" ADD CONSTRAINT "student_races_calibration_session_id_scheduled_sessions_id_fk" FOREIGN KEY ("calibration_session_id") REFERENCES "public"."scheduled_sessions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "student_races" ADD CONSTRAINT "student_races_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_fueling_trials_stage" ON "fueling_trials" USING btree ("protocol_id","stage");
--> statement-breakpoint
CREATE INDEX "idx_fueling_trials_user_day" ON "fueling_trials" USING btree ("user_id","scheduled_on");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_race_fueling_protocols_version" ON "race_fueling_protocols" USING btree ("race_id","version");
--> statement-breakpoint
CREATE INDEX "idx_race_fueling_protocols_user" ON "race_fueling_protocols" USING btree ("user_id","status");
--> statement-breakpoint
CREATE INDEX "idx_student_races_user" ON "student_races" USING btree ("user_id","status","race_date");
--> statement-breakpoint
CREATE UNIQUE INDEX "uq_student_races_active_a" ON "student_races" USING btree ("user_id") WHERE "student_races"."status" = 'ACTIVE' AND "student_races"."priority" = 'A';
--> statement-breakpoint
ALTER TABLE "coaching_proposals" ADD CONSTRAINT "ck_coaching_proposals_action" CHECK ("coaching_proposals"."action_type" in ('RESCHEDULE_WEEK', 'ADD_SESSION', 'SUBSTITUTE_EXERCISE', 'SHORTEN_SESSION', 'ADJUST_WEEKLY_VOLUME', 'PUBLISH_TRAINING_PLAN', 'PUBLISH_NUTRITION_PLAN', 'PUBLISH_RACE_FUELING', 'ADJUST_ENERGY_TARGET', 'ADJUST_MEAL_GUIDANCE', 'DEFINE_STRATEGY', 'RECORD_PREFERENCE', 'RECORD_CONSTRAINT', 'SEND_MESSAGE', 'ASK_STUDENT'));
--> statement-breakpoint
ALTER TABLE "domain_events" DROP CONSTRAINT "ck_domain_events_type";--> statement-breakpoint
ALTER TABLE "domain_events" ADD CONSTRAINT "ck_domain_events_type" CHECK ("domain_events"."type" in ('OnboardingCompleted', 'StrategyDefined', 'PlanVersionPublished', 'NutritionPlanPublished', 'SessionScheduled', 'SessionRescheduled', 'SessionExecuted', 'SessionMissed', 'FoodLogged', 'CheckInSubmitted', 'BodyAssessmentRecorded', 'ConstraintChanged', 'RoutineChangeRequested', 'RaceRegistered', 'PreferenceObserved', 'InboundMessageReceived', 'ProposalCreated', 'DecisionMade', 'DecisionExecuted', 'SafetySignalRaised', 'ExceptionOpened', 'ExceptionResolved', 'MethodologyPublished', 'SubscriptionActivated', 'SubscriptionPaymentFailed', 'SubscriptionCanceled'));
