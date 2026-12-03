-- Sino do painel: "Marcar todas como lidas" guarda o instante por conta da equipe. O número do
-- sino passa a contar só os casos abertos que chegaram depois disso (vale em qualquer aparelho).
ALTER TABLE "staff" ADD COLUMN "notifications_read_at" timestamp with time zone;
