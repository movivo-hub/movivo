ALTER TABLE "exercise_catalog_entries" ADD COLUMN "levels" jsonb;--> statement-breakpoint
UPDATE "exercise_catalog_entries"
SET "levels" = CASE "min_level"
  WHEN 'INICIANTE' THEN '["INICIANTE","INTERMEDIARIO","AVANCADO"]'::jsonb
  WHEN 'INTERMEDIARIO' THEN '["INTERMEDIARIO","AVANCADO"]'::jsonb
  WHEN 'AVANCADO' THEN '["AVANCADO"]'::jsonb
END
WHERE "levels" IS NULL;
