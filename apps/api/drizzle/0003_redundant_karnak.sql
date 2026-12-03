CREATE TYPE "public"."parq_state" AS ENUM('LIBERADO', 'BLOQUEADO_AGUARDANDO_CLEARANCE', 'LIBERADO_COM_RESSALVA_RT');--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ALTER COLUMN "data_block_2" SET DATA TYPE bytea USING NULL::bytea;--> statement-breakpoint
ALTER TABLE "anamnesis_sessions" ADD COLUMN "parq_state" "parq_state";