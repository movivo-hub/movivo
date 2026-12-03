-- Sócios: pessoas com dados próprios (função, contato, CPF cifrado, vesting), motivo de cada
-- composição e cofre de documentos da empresa (arquivo cifrado no banco).
--
-- A composição societária continua versionada por vigência em "partners": cada linha é a
-- participação de uma pessoa numa composição. A pessoa ("partner_people") é estável entre as
-- composições, então renomear ou atualizar o contato não reescreve o histórico.

CREATE TABLE "partner_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"role" text,
	"email" text,
	"phone" text,
	-- CPF cifrado pela cifra de aplicação; a tela só vê os 4 últimos dígitos.
	"document_encrypted" text,
	"document_last4" varchar(4),
	"joined_on" date,
	"vesting_start" date,
	"vesting_cliff_months" integer,
	"vesting_total_months" integer,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ck_partner_people_vesting" CHECK (
		("vesting_total_months" IS NULL OR "vesting_total_months" BETWEEN 1 AND 120)
		AND ("vesting_cliff_months" IS NULL OR "vesting_cliff_months" BETWEEN 0 AND 120)
		AND ("vesting_cliff_months" IS NULL OR "vesting_total_months" IS NULL OR "vesting_cliff_months" <= "vesting_total_months")
	)
);--> statement-breakpoint
ALTER TABLE "partner_people" ADD CONSTRAINT "partner_people_created_by_staff_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint

ALTER TABLE "partners" ADD COLUMN "person_id" uuid;--> statement-breakpoint
ALTER TABLE "partners" ADD COLUMN "change_reason" text;--> statement-breakpoint
ALTER TABLE "partners" ADD CONSTRAINT "partners_person_id_partner_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."partner_people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_partners_person" ON "partners" USING btree ("person_id");--> statement-breakpoint

CREATE TABLE "company_documents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"category" text NOT NULL,
	"description" text,
	"file_name" text NOT NULL,
	"mime_type" text NOT NULL,
	"size_bytes" integer NOT NULL,
	"sha256" varchar(64) NOT NULL,
	"document_date" date,
	"expires_on" date,
	"person_id" uuid,
	"uploaded_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"deleted_by" uuid,
	CONSTRAINT "ck_company_documents_size" CHECK ("size_bytes" > 0)
);--> statement-breakpoint
ALTER TABLE "company_documents" ADD CONSTRAINT "company_documents_person_id_partner_people_id_fk" FOREIGN KEY ("person_id") REFERENCES "public"."partner_people"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_documents" ADD CONSTRAINT "company_documents_uploaded_by_staff_id_fk" FOREIGN KEY ("uploaded_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "company_documents" ADD CONSTRAINT "company_documents_deleted_by_staff_id_fk" FOREIGN KEY ("deleted_by") REFERENCES "public"."staff"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_company_documents_category" ON "company_documents" USING btree ("category") WHERE "deleted_at" IS NULL;--> statement-breakpoint

CREATE TABLE "company_document_blobs" (
	"document_id" uuid PRIMARY KEY NOT NULL,
	-- Arquivo cifrado (envelope AES-256-GCM / Vault Transit). Apagado quando o documento é excluído.
	"payload" bytea NOT NULL
);--> statement-breakpoint
ALTER TABLE "company_document_blobs" ADD CONSTRAINT "company_document_blobs_document_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."company_documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint

-- Sócios fundadores (decisão do fundador, 2026-11-29). A composição provisória semeada em
-- 0025 (5 × 20%, com nomes de trabalho) é SUBSTITUÍDA, mantendo a data de registro
-- 2026-07-22: só muda a participação do Rodrigo e sai quem não seguiu no projeto.
-- Só substitui se ninguém alterou a composição pela tela (linha com `created_by`).
DO $$
DECLARE
	has_manual boolean;
BEGIN
	SELECT EXISTS (SELECT 1 FROM "partners" WHERE "created_by" IS NOT NULL) INTO has_manual;
	IF NOT has_manual THEN
		DELETE FROM "partners";
		INSERT INTO "partner_people" ("id", "name", "role", "joined_on", "notes") VALUES
			('5b0c2a10-0001-4000-8000-000000000001', 'Rodrigo Cavalcante de Barros', 'Desenvolvimento e produto', '2026-07-22', 'Sócio fundador'),
			('5b0c2a10-0002-4000-8000-000000000002', 'Cahuã Prudente de Sousa Lima', 'Marca, marketing e vendas', '2026-07-22', 'Sócio fundador'),
			('5b0c2a10-0003-4000-8000-000000000003', 'Pedro Maciel Carneiro Ferreira', 'Desenvolvimento', '2026-07-22', 'Sócio fundador'),
			('5b0c2a10-0004-4000-8000-000000000004', 'Leonardo Rodrigues Brito', NULL, '2026-07-22', 'Sócio fundador');
		INSERT INTO "partners" ("name", "share_basis_points", "valid_from", "notes", "person_id", "change_reason") VALUES
			('Rodrigo Cavalcante de Barros', 4000, '2026-07-22', 'Sócio fundador', '5b0c2a10-0001-4000-8000-000000000001', 'Composição dos sócios fundadores'),
			('Cahuã Prudente de Sousa Lima', 2000, '2026-07-22', 'Sócio fundador', '5b0c2a10-0002-4000-8000-000000000002', 'Composição dos sócios fundadores'),
			('Pedro Maciel Carneiro Ferreira', 2000, '2026-07-22', 'Sócio fundador', '5b0c2a10-0003-4000-8000-000000000003', 'Composição dos sócios fundadores'),
			('Leonardo Rodrigues Brito', 2000, '2026-07-22', 'Sócio fundador', '5b0c2a10-0004-4000-8000-000000000004', 'Composição dos sócios fundadores');
	END IF;
END $$;--> statement-breakpoint

-- Composições já alteradas pela tela: cada nome vira uma pessoa, ligada às suas linhas.
INSERT INTO "partner_people" ("name", "notes")
SELECT DISTINCT p."name", 'Cadastrado a partir do histórico da composição'
FROM "partners" p
WHERE p."person_id" IS NULL;--> statement-breakpoint
UPDATE "partners" p SET "person_id" = pp."id"
FROM "partner_people" pp
WHERE p."person_id" IS NULL AND pp."name" = p."name";--> statement-breakpoint

-- A soma em 10.000 bps é conferida agora (e não no fim da transação de migrações), para não
-- deixar evento pendente do trigger diferido antes de um ALTER TABLE futuro em "partners".
SET CONSTRAINTS "trg_partners_share_total" IMMEDIATE;
