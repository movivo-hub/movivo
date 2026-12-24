ALTER TABLE "model_runs" ALTER COLUMN "prompt_version" SET DATA TYPE varchar(160);--> statement-breakpoint
ALTER TABLE "eval_runs" ALTER COLUMN "prompt_version" SET DATA TYPE varchar(160);
