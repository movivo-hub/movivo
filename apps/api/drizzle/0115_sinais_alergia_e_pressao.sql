-- Dois sinais de segurança novos (teste do WhatsApp de 2026-11-25): reação alérgica (emergência)
-- e pressão arterial elevada informada pelo aluno (urgente). Sem eles, o alerta não era gravado.
ALTER TABLE "safety_events" DROP CONSTRAINT "ck_safety_events_kind";--> statement-breakpoint
ALTER TABLE "safety_events" ADD CONSTRAINT "ck_safety_events_kind" CHECK ("safety_events"."kind" in ('PARQ_POSITIVE', 'CHEST_PAIN', 'FAINTING_OR_DIZZINESS', 'SHORTNESS_OF_BREATH', 'SEVERE_PAIN', 'PERSISTENT_PAIN', 'NEW_INJURY', 'MEDICATION_CHANGE', 'PREGNANCY', 'RECENT_SURGERY', 'EATING_DISORDER_SIGNS', 'RAPID_WEIGHT_CHANGE', 'MENTAL_DISTRESS', 'ALLERGIC_REACTION', 'HIGH_BLOOD_PRESSURE', 'OTHER'));
