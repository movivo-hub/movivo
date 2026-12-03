import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import { migrationPostgresTls } from './postgres-tls';

import { loadEnv } from '../config/load-env';
import { seedDefaultAiConfig } from './default-ai-config';
import { seedDefaultArticles } from './default-articles';
import { seedReferenceFoods } from './reference-foods';
import { sqlIdentifier } from './sql-identifier';
import {
  buildAiForbiddenTopicsImmutabilitySql,
  buildAiGuardrailRulesImmutabilitySql,
  buildAuditIntegritySql,
  buildAdSpendImmutabilitySql,
  buildExpensesImmutabilitySql,
  buildFaqEntriesImmutabilitySql,
  buildKnowledgeDocumentsSecuritySql,
  buildPaymentsImmutabilitySql,
  buildProfessionalAccessSql,
  buildRlsPoliciesSql,
  buildStatusTransitionsImmutabilitySql,
  RLS_TENANT_TABLES,
} from './security-policies';

const apiRoot = process.cwd();

const { env } = loadEnv();

const host = env.MIGRATION_DATABASE_HOST ?? env.DATABASE_HOST;
const port = Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT);
const user = env.MIGRATION_DATABASE_USER ?? 'movivo_migrator';
const password = env.MIGRATION_DATABASE_PASSWORD;
const database = env.DATABASE_NAME;
const appRole = sqlIdentifier(env.DATABASE_USER ?? 'movivo_app');

if (!host || !Number.isFinite(port) || !user || !password || !database) {
  throw new Error(
    '[db:migrate] Configuração de migração incompleta. Defina MIGRATION_DATABASE_* ' +
      'em apps/api/.env (ver .env.example e README). A migração usa conexão DIRETA, não a 5433.',
  );
}

if (port === 5433) {
  throw new Error(
    '[db:migrate] A porta de migração aponta para o PgBouncer (5433). ' +
      'Advisory locks de sessão não sobrevivem a transaction pooling — use a porta direta do Postgres.',
  );
}

const GRANTS_SQL = (role: string) => `
  GRANT USAGE ON SCHEMA public TO ${sqlIdentifier(role)};
  GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO ${sqlIdentifier(role)};
  GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO ${sqlIdentifier(role)};
  -- EXECUTE nas funções do schema (inclui pgp_sym_encrypt/decrypt do pgcrypto,
  -- usadas pelo HealthCipherService — US-1.1/TASK-1.1.3). O init já concede em
  -- dev; reafirmar aqui cobre bancos provisionados fora do init (RDS/staging).
  GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ${sqlIdentifier(role)};

  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${sqlIdentifier(role)};
  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT USAGE, SELECT ON SEQUENCES TO ${sqlIdentifier(role)};
  ALTER DEFAULT PRIVILEGES IN SCHEMA public
    GRANT EXECUTE ON FUNCTIONS TO ${sqlIdentifier(role)};

  -- Reafirma o que a role NÃO pode: criar objeto no schema.
  REVOKE CREATE ON SCHEMA public FROM ${sqlIdentifier(role)};
`;

const REQUIRED_EXTENSIONS = ['vector', 'uuid-ossp', 'pgcrypto', 'unaccent'] as const;

const KNOWLEDGE_BASE_SQL = (role: string) => `
  CREATE INDEX IF NOT EXISTS idx_knowledge_base_embedding
    ON knowledge_base USING hnsw (embedding vector_cosine_ops)
    WITH (m = 16, ef_construction = 64);
  CREATE INDEX IF NOT EXISTS idx_knowledge_base_fts_pt
    ON knowledge_base USING gin (to_tsvector('portuguese', chunk_text));
  REVOKE INSERT, UPDATE, DELETE ON knowledge_base FROM ${sqlIdentifier(role)};
`;

async function ensureExtensions(sql: postgres.Sql): Promise<void> {
  const present = await sql<{ extname: string }[]>`SELECT extname FROM pg_extension`;
  const have = new Set(present.map((row) => row.extname));

  for (const ext of REQUIRED_EXTENSIONS) {
    if (have.has(ext)) continue;
    try {
      await sql.unsafe(`CREATE EXTENSION IF NOT EXISTS "${ext}"`);
      console.log(`[db:migrate] Extensão "${ext}" criada.`);
    } catch (error) {
      throw new Error(
        `[db:migrate] Extensão "${ext}" ausente e não pôde ser criada por ${user}. ` +
          'Crie-a com um papel privilegiado (o init do container já faz isso em dev — ver infra/postgres/init).',
        { cause: error },
      );
    }
  }
  console.log(`[db:migrate] Extensões OK: ${REQUIRED_EXTENSIONS.join(', ')}.`);
}

async function main(): Promise<void> {
  const sql = postgres({
    host,
    port,
    user,
    password,
    database,
    ssl: migrationPostgresTls(env, host),
    max: 1,
    idle_timeout: 5,
    onnotice: () => undefined,
  });

  try {
    await ensureExtensions(sql);

    console.log(`[db:migrate] Aplicando migrações em ${user}@${host}:${port}/${database} …`);
    await migrate(drizzle(sql), { migrationsFolder: resolve(apiRoot, 'drizzle') });
    console.log('[db:migrate] Migrações aplicadas.');

    const legacyRows = await sql<{ count: number }[]>`
      SELECT count(*)::int AS count FROM short_links WHERE target_url NOT LIKE 'pgp:v1:%'`;
    const legacyLinks = legacyRows[0]?.count ?? 0;
    if (legacyLinks > 0) {
      if (!env.PGCRYPTO_KEY)
        throw new Error('[db:migrate] PGCRYPTO_KEY runtime obrigatória para cifrar aliases.');
      await sql`UPDATE short_links SET target_url = 'pgp:v1:' ||
        replace(encode(pgp_sym_encrypt(target_url, ${env.PGCRYPTO_KEY}), 'base64'), E'\n', '')
        WHERE target_url NOT LIKE 'pgp:v1:%'`;
      console.log(`[db:migrate] ${legacyLinks} destinos de aliases cifrados.`);
    }

    console.log(`[db:migrate] Reconciliando grants mínimos de ${appRole} …`);
    await sql.unsafe(GRANTS_SQL(appRole));
    console.log('[db:migrate] Grants aplicados.');

    console.log('[db:migrate] Reconciliando corpus RAG (HNSW + read-only) …');
    await sql.unsafe(KNOWLEDGE_BASE_SQL(appRole));
    console.log('[db:migrate] Corpus RAG OK.');

    await sql.unsafe(buildProfessionalAccessSql(appRole));
    console.log('[db:migrate] Funcoes de consentimento reconciliadas.');

    console.log('[db:migrate] Reconciliando políticas RLS (FORCE) das tabelas de titular …');
    await sql.begin((tx) => tx.unsafe(buildRlsPoliciesSql()));
    console.log(`[db:migrate] RLS FORCE ativa em: ${RLS_TENANT_TABLES.join(', ')}.`);

    await sql.unsafe(buildAuditIntegritySql(appRole));
    console.log('[db:migrate] audit_logs append-only e hash chain reconciliados.');

    await sql.unsafe(buildFaqEntriesImmutabilitySql(appRole));
    console.log('[db:migrate] faq_entries append-only reconciliado.');

    await sql.unsafe(buildAiGuardrailRulesImmutabilitySql(appRole));
    console.log('[db:migrate] ai_guardrail_rules append-only reconciliado.');

    await sql.unsafe(buildAiForbiddenTopicsImmutabilitySql(appRole));
    console.log('[db:migrate] ai_forbidden_topics append-only reconciliado.');

    await sql.unsafe(buildKnowledgeDocumentsSecuritySql(appRole));
    console.log('[db:migrate] documentos RAG e gate de aprovação reconciliados.');

    await sql.unsafe(buildStatusTransitionsImmutabilitySql(appRole));
    console.log('[db:migrate] user_status_transitions append-only reconciliado.');

    await sql.unsafe(buildExpensesImmutabilitySql(appRole));
    console.log('[db:migrate] expenses append-only reconciliado.');

    await sql.unsafe(buildPaymentsImmutabilitySql(appRole));
    console.log('[db:migrate] payments append-only reconciliado.');

    await sql.unsafe(buildAdSpendImmutabilitySql(appRole));
    console.log('[db:migrate] ad_spend append-only reconciliado.');

    const [check] = await sql<{ bypassrls: boolean; superuser: boolean; owns: number }[]>`
      SELECT
        (SELECT rolbypassrls FROM pg_roles WHERE rolname = ${appRole}) AS bypassrls,
        (SELECT rolsuper FROM pg_roles WHERE rolname = ${appRole}) AS superuser,
        (SELECT count(*)::int FROM pg_tables
          WHERE schemaname = 'public' AND tableowner = ${appRole}) AS owns
    `;

    if (check?.bypassrls || check?.superuser) {
      throw new Error(
        `[db:migrate] VIOLAÇÃO: ${appRole} tem BYPASSRLS ou SUPERUSER (ARQUITETURA.md §12.13).`,
      );
    }
    if (check && check.owns > 0) {
      throw new Error(
        `[db:migrate] VIOLAÇÃO: ${appRole} é dona de ${check.owns} tabela(s). ` +
          'A role de runtime não pode ter ownership (Sato §9).',
      );
    }
    console.log(`[db:migrate] OK — ${appRole}: BYPASSRLS=false, tabelas próprias=0.`);

    const rls = await sql<{ table: string; enabled: boolean; forced: boolean }[]>`
      SELECT relname AS table, relrowsecurity AS enabled, relforcerowsecurity AS forced
      FROM pg_class
      WHERE relname = ANY(${RLS_TENANT_TABLES}) AND relkind = 'r'
        AND relnamespace = 'public'::regnamespace
    `;
    const notForced = rls.filter((r) => !r.enabled || !r.forced).map((r) => r.table);
    const missing = RLS_TENANT_TABLES.filter((t) => !rls.some((r) => r.table === t));
    if (notForced.length > 0 || missing.length > 0) {
      throw new Error(
        `[db:migrate] VIOLAÇÃO RLS: sem ENABLE+FORCE em [${[...notForced, ...missing].join(', ')}] ` +
          '(Sato §4.2). O isolamento entre titulares de dado de saúde estaria aberto.',
      );
    }
    console.log(`[db:migrate] OK — RLS ENABLE+FORCE confirmada em ${rls.length} tabela(s).`);

    const referenceFoods = await seedReferenceFoods(drizzle(sql), apiRoot);
    console.log(
      `[db:migrate] Alimentos padrão (TACO 4ª ed. + complementos): ${referenceFoods} novo(s).`,
    );

    const defaultArticles = await seedDefaultArticles(sql, apiRoot);
    console.log(`[db:migrate] Artigos padrão da Base de Conhecimento: ${defaultArticles} novo(s).`);

    const defaultAiConfig = await seedDefaultAiConfig(sql);
    console.log(
      `[db:migrate] FAQ padrão: ${defaultAiConfig.faq} novo(s); guardrails L1 padrão: ${defaultAiConfig.guardrails} novo(s).`,
    );
  } finally {
    await sql.end({ timeout: 5 });
  }
}

try {
  readFileSync(resolve(apiRoot, 'drizzle', 'meta', '_journal.json'), 'utf8');
} catch {
  throw new Error(
    '[db:migrate] Nenhuma migração encontrada em apps/api/drizzle. Rode `pnpm --filter @movivo/api db:generate` antes.',
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
