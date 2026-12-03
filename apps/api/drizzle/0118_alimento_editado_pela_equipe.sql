-- Base de alimentos editável pela equipe (Base de Conhecimento → TACO): alimento criado, editado ou
-- excluído no painel ganha a marca `team_edited_at`, e a reimportação da planilha da TACO não
-- sobrescreve nem reativa esse alimento.
ALTER TABLE "food_items" ADD COLUMN "team_edited_at" timestamp with time zone;
