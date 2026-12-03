import { z } from 'zod';

import { parseDurationSeconds } from './app-config.service';
import { SECRET_KEYS } from './resolve-file-secrets';

export const PGBOUNCER_DEFAULT_PORT = 5433;
export const POSTGRES_DIRECT_PORT = 5432;

const envBoolean = z.union([z.boolean(), z.string()]).transform((value, ctx) => {
  if (typeof value === 'boolean') return value;
  const normalized = value.trim().toLowerCase();
  if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) return true;
  if (['false', '0', 'no', 'n', 'off'].includes(normalized)) return false;
  ctx.addIssue({ code: 'custom', message: `valor booleano inválido: "${value}"` });
  return z.NEVER;
});

const envPort = z.coerce.number().int().min(1).max(65535);

const csv = (label: string) =>
  z
    .string()
    .transform((value) =>
      value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean),
    )
    .refine((list) => list.length > 0, { message: `${label} não pode ser uma lista vazia` });

const sentinelHosts = z.string().transform((value, ctx) => {
  const parsed = value
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => {
      const separator = entry.lastIndexOf(':');
      const host = separator === -1 ? entry : entry.slice(0, separator);
      const port = separator === -1 ? Number.NaN : Number(entry.slice(separator + 1));
      return { host, port };
    });

  if (parsed.length === 0) {
    ctx.addIssue({ code: 'custom', message: 'informe ao menos um `host:porta` de Sentinel' });
    return z.NEVER;
  }
  for (const { host, port } of parsed) {
    if (!host || !Number.isInteger(port) || port < 1 || port > 65535) {
      ctx.addIssue({ code: 'custom', message: `entrada de Sentinel inválida: "${host}:${port}"` });
      return z.NEVER;
    }
  }
  return parsed;
});

const natMap = z.string().transform((value, ctx) => {
  try {
    const parsed: unknown = JSON.parse(value);
    return z.record(z.string(), z.object({ host: z.string().min(1), port: envPort })).parse(parsed);
  } catch {
    ctx.addIssue({
      code: 'custom',
      message: 'REDIS_NAT_MAP deve ser um JSON no formato {"host:porta":{"host":"...","port":N}}',
    });
    return z.NEVER;
  }
});

export const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_ENV: z.string().min(1).default('local'),
    TZ: z.string().min(1).default('America/Sao_Paulo'),

    API_PORT: envPort.default(3001),
    HTTP_BIND_HOST: z.string().min(1).default('0.0.0.0'),
    API_GLOBAL_PREFIX: z.string().min(1).default('api/v1'),
    API_CORS_ORIGINS: csv('API_CORS_ORIGINS'),
    API_PUBLIC_URL: z.string().url().default('http://localhost:3001'),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'])
      .default('info'),
    LOG_REDACT_PII: envBoolean.default(true),

    DATABASE_HOST: z.string().min(1),
    DATABASE_PORT: envPort,
    DATABASE_NAME: z.string().min(1),
    DATABASE_USER: z.string().min(1),
    DATABASE_PASSWORD: z.string().min(1),
    DATABASE_SSL: envBoolean.default(false),
    DATABASE_SSL_CA: z.string().min(1).optional(),
    DATABASE_PREPARE: envBoolean.default(false),
    DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DATABASE_CONNECT_TIMEOUT_SECONDS: z.coerce.number().int().min(1).max(60).default(10),

    MIGRATION_DATABASE_HOST: z.string().min(1).optional(),
    MIGRATION_DATABASE_PORT: envPort.optional(),
    MIGRATION_DATABASE_USER: z.string().min(1).optional(),
    MIGRATION_DATABASE_PASSWORD: z.string().min(1).optional(),
    MIGRATION_DATABASE_SSL: envBoolean.optional(),
    MIGRATION_DATABASE_SSL_CA: z.string().min(1).optional(),

    REDIS_SENTINEL_HOSTS: sentinelHosts,
    REDIS_SENTINEL_MASTER_NAME: z.string().min(1),
    REDIS_DB: z.coerce.number().int().min(0).max(15).default(0),
    REDIS_TLS_ENABLED: envBoolean.default(false),
    REDIS_TLS_CA: z.string().min(1).optional(),
    REDIS_KEY_PREFIX: z.string().min(1).default('movivo'),
    REDIS_PASSWORD: z.string().min(1),
    REDIS_SENTINEL_PASSWORD: z.string().min(1).optional(),
    REDIS_NAT_MAP: natMap.optional(),

    PGCRYPTO_KEY: z.string().min(1),

    HEALTH_CIPHER_PROVIDER: z.enum(['LOCAL', 'VAULT']).default('LOCAL'),
    HEALTH_CIPHER_KEY_ID: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/)
      .default('legacy-derived'),
    HEALTH_CIPHER_KEYRING: z
      .string()
      .optional()
      .superRefine((value, ctx) => {
        if (value === undefined) return;
        try {
          const keys: unknown = JSON.parse(value);
          if (
            !keys ||
            typeof keys !== 'object' ||
            Array.isArray(keys) ||
            !Object.entries(keys).length ||
            Object.entries(keys).some(
              ([id, key]) =>
                id === 'legacy-derived' ||
                !/^[a-zA-Z0-9_-]{1,80}$/.test(id) ||
                typeof key !== 'string' ||
                !/^[A-Za-z0-9+/]{43}=$/.test(key) ||
                Buffer.from(key, 'base64').length !== 32,
            )
          ) {
            throw new Error();
          }
        } catch {
          ctx.addIssue({
            code: 'custom',
            message: 'keyring deve ser JSON de IDs não reservados e chaves base64 de 32 bytes',
          });
        }
      }),
    VAULT_ADDR: z
      .string()
      .url()
      .refine((url) => {
        const parsed = new URL(url);
        return (
          parsed.protocol === 'https:' &&
          !parsed.username &&
          !parsed.password &&
          parsed.pathname === '/' &&
          !parsed.search &&
          !parsed.hash
        );
      }, 'Vault exige origem HTTPS sem credenciais ou caminho')
      .optional(),
    VAULT_TOKEN: z.string().min(1).optional(),
    VAULT_CA: z.string().min(1).optional(),
    VAULT_TRANSIT_KEY: z
      .string()
      .regex(/^[a-zA-Z0-9_-]{1,80}$/)
      .default('movivo-health'),
    VAULT_TRANSIT_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(5000),

    JWT_ALGORITHM: z.literal('RS256').default('RS256'),
    JWT_KEY_ID: z.string().min(1).default('movivo-2026-q3'),
    JWT_PRIVATE_KEY: z.string().min(1),
    JWT_PUBLIC_KEY: z.string().min(1),
    JWT_PUBLIC_KEY_PREVIOUS: z.string().min(1).optional(),
    JWT_KEY_ID_PREVIOUS: z.string().min(1).optional(),
    JWT_ACCESS_TTL: z
      .string()
      .trim()
      .regex(/^[1-9]\d*[smhd]$/)
      .refine(
        (value) => /^[1-9]\d*[smhd]$/.test(value) && parseDurationSeconds(value) <= 900,
        'Access deve expirar em no máximo 15 minutos.',
      )
      .default('15m'),
    JWT_REFRESH_TTL: z
      .string()
      .trim()
      .regex(/^[1-9]\d*[smhd]$/)
      .refine(
        (value) => /^[1-9]\d*[smhd]$/.test(value) && parseDurationSeconds(value) <= 2_592_000,
        'Refresh deve expirar em no máximo 30 dias.',
      )
      .default('30d'),

    AUTH_MFA_REQUIRED: envBoolean.default(false),
    AUTH_MFA_ISSUER: z.string().trim().min(1).max(60).default('MOVIVO'),

    DEEPSEEK_API_KEY: z.string().min(1).optional(),
    OPENAI_API_KEY: z.string().min(1).optional(),
    ANTHROPIC_API_KEY: z.string().min(1).optional(),
    LLM_PRIMARY_MODEL: z.string().min(1).default('deepseek-v4-pro'),
    LLM_FALLBACK_MODEL: z.string().min(1).default('gpt-4.1'),
    LLM_SECONDARY_FALLBACK_MODEL: z.string().min(1).default('claude-sonnet-4-5'),
    LLM_EVAL_MODEL: z.string().min(1).default('deepseek-flash'),
    LLM_DEEPSEEK_HEALTH_DATA_APPROVED: envBoolean.default(false),
    LLM_OPENAI_HEALTH_DATA_APPROVED: envBoolean.default(false),
    LLM_ANTHROPIC_HEALTH_DATA_APPROVED: envBoolean.default(false),
    LLM_MAX_TOKENS: z.coerce.number().int().min(1).max(32_000).default(4096),
    LLM_TIMEOUT_MS: z.coerce.number().int().min(500).max(60_000).default(15_000),
    LLM_USER_DAILY_MESSAGE_LIMIT: z.coerce.number().int().min(1).default(90),
    LLM_DAILY_COST_ALERT_BRL: z.coerce.number().positive().default(0.5),
    LLM_USD_BRL_RATE: z.coerce.number().positive().default(5.5),

    PUBLIC_SITE_URL: z.string().url().default('http://localhost:3000'),
    STAFF_QUEUE_ALERT_PHONE: z
      .string()
      .regex(/^\+?[1-9]\d{9,14}$/, 'STAFF_QUEUE_ALERT_PHONE deve estar em formato E.164')
      .optional(),

    EVOLUTION_API_URL: z.string().url().default('http://localhost:8081'),
    EVOLUTION_API_KEY: z.string().min(1).optional(),
    EVOLUTION_WEBHOOK_TOKEN: z.string().min(43).optional(),
    POSTHOG_PERSONAL_API_KEY: z
      .string()
      .regex(/^phx_[A-Za-z0-9_-]{20,}$/, 'POSTHOG_PERSONAL_API_KEY deve ser uma chave pessoal phx_')
      .optional(),
    POSTHOG_PROJECT_ID: z
      .string()
      .regex(/^\d{1,12}$/, 'POSTHOG_PROJECT_ID deve ser o id numérico do projeto')
      .optional(),
    POSTHOG_API_HOST: z.string().url().default('https://us.posthog.com'),
    RESEND_API_KEY: z
      .string()
      .regex(/^re_[A-Za-z0-9_]{10,}$/, 'RESEND_API_KEY deve ser uma chave re_ do Resend')
      .optional(),
    EMAIL_FROM: z.string().min(3).max(200).default('MOVIVO <parcerias@movivo.com.br>'),
    EMAIL_REPLY_TO: z.email().optional(),
    GITHUB_TOKEN: z.string().min(20).max(255).optional(),
    GITHUB_REPOSITORY: z
      .string()
      .regex(/^[\w.-]+\/[\w.-]+$/, 'GITHUB_REPOSITORY deve ser dono/nome')
      .optional(),
    GRAFANA_OTLP_ENDPOINT: z.url().optional(),
    GRAFANA_OTLP_INSTANCE_ID: z
      .string()
      .regex(/^\d{3,12}$/)
      .optional(),
    GRAFANA_OTLP_TOKEN: z.string().min(20).max(512).optional(),
    STRAVA_CLIENT_ID: z
      .string()
      .regex(/^\d{1,12}$/)
      .optional(),
    STRAVA_CLIENT_SECRET: z.string().min(20).optional(),
    STRAVA_WEBHOOK_VERIFY_TOKEN: z.string().min(32).optional(),
    STT_OPENAI_HEALTH_DATA_APPROVED: envBoolean.default(false),
    AUDIO_TRANSCRIPTION_MAX_DURATION_SECONDS: z.coerce.number().int().min(5).max(600).default(120),
    AUDIO_TRANSCRIPTION_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60_000).default(20_000),
    GROQ_API_KEY: z.string().min(1).optional(),
    GEMINI_API_KEY: z.string().min(1).optional(),
    GEMINI_MODEL: z
      .string()
      .regex(/^gemini-[a-z0-9.-]{2,60}$/)
      .default('gemini-3.8-flash'),
    GEMINI_FALLBACK_MODEL: z
      .string()
      .regex(/^gemini-[a-z0-9.-]{2,60}$/)
      .default('gemini-3.5-flash-lite'),
    MCP_OAUTH_REDIRECT_HOSTS: z
      .string()
      .default('claude.ai,claude.com,chatgpt.com,chat.openai.com'),
    ADMIN_PANEL_URL: z.url().optional(),
    STT_GROQ_HEALTH_DATA_APPROVED: envBoolean.default(false),

    RAG_ENABLED: envBoolean.default(false),
    RAG_PROACTIVE_ENABLED: envBoolean.default(false),
    SHARE_CARD_PREVIEW_ENABLED: envBoolean.default(false),
    WHATSAPP_SANDBOX_PHONE_PREFIX: z
      .string()
      .regex(/^\+\d{6,14}$/, 'Prefixo do sandbox em E.164, ex.: +5511900000')
      .optional(),
    RAG_MIN_COSINE: z.coerce.number().min(0).max(1).default(0.3),
    RAG_RERANK_MIN_SCORE: z.coerce.number().min(0).max(1).default(0.5),
    RAG_TOP_K: z.coerce.number().int().min(1).max(10).default(3),
    RAG_CANDIDATES: z.coerce.number().int().min(1).max(100).default(20),

    KNOWLEDGE_OPENAI_EMBEDDING_HEALTH_DATA_APPROVED: envBoolean.default(false),
    KNOWLEDGE_UPLOAD_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1_024)
      .max(10 * 1024 * 1024)
      .default(10 * 1024 * 1024),

    AVATAR_UPLOAD_DIR: z.string().min(1).default('./uploads/avatars'),
    AVATAR_UPLOAD_MAX_BYTES: z.coerce
      .number()
      .int()
      .min(1_024)
      .max(5 * 1024 * 1024)
      .default(2 * 1024 * 1024),

    CONVERSATION_MEDIA_DIR: z.string().min(1).default('./uploads/conversation-media'),

    PAYMENT_PROVIDER: z.enum(['MOCK', 'ASAAS']).default('MOCK'),
    ASAAS_API_URL: z
      .enum(['https://api-sandbox.asaas.com/v3', 'https://api.asaas.com/v3'])
      .default('https://api-sandbox.asaas.com/v3'),
    ASAAS_API_KEY: z.string().min(1).optional(),
    ASAAS_WEBHOOK_SECRET: z.string().min(32).max(255).optional(),
    ASAAS_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(30_000).default(10_000),
    SUBSCRIPTION_PAST_DUE_GRACE_DAYS: z.coerce.number().int().min(0).max(30).default(3),

    DEV_PROFESSIONAL_PASSWORD: z.string().min(12).optional(),
  })
  .superRefine((config, ctx) => {
    if (config.DATABASE_SSL_CA && !config.DATABASE_SSL) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_SSL'],
        message: 'CA configurada exige DATABASE_SSL=true',
      });
    }
    if (config.REDIS_TLS_CA && !config.REDIS_TLS_ENABLED) {
      ctx.addIssue({
        code: 'custom',
        path: ['REDIS_TLS_ENABLED'],
        message: 'CA configurada exige REDIS_TLS_ENABLED=true',
      });
    }

    if (config.HEALTH_CIPHER_PROVIDER === 'VAULT' && (!config.VAULT_ADDR || !config.VAULT_TOKEN)) {
      ctx.addIssue({
        code: 'custom',
        path: ['VAULT_ADDR'],
        message: 'Vault exige VAULT_ADDR e VAULT_TOKEN_FILE',
      });
    }
    if (config.HEALTH_CIPHER_KEYRING) {
      try {
        const keys = JSON.parse(config.HEALTH_CIPHER_KEYRING) as Record<string, string>;
        if (!Object.hasOwn(keys, config.HEALTH_CIPHER_KEY_ID)) {
          ctx.addIssue({
            code: 'custom',
            path: ['HEALTH_CIPHER_KEY_ID'],
            message: 'ID ativo deve existir no keyring',
          });
        }
      } catch {}
    } else if (
      config.HEALTH_CIPHER_PROVIDER === 'LOCAL' &&
      config.HEALTH_CIPHER_KEY_ID !== 'legacy-derived'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['HEALTH_CIPHER_KEYRING'],
        message: 'keyring obrigatório para ID não legado',
      });
    }

    if (config.DATABASE_PORT === POSTGRES_DIRECT_PORT) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_PORT'],
        message:
          `o runtime da API não pode conectar na ${POSTGRES_DIRECT_PORT} (Postgres direto). ` +
          `Use ${PGBOUNCER_DEFAULT_PORT} (PgBouncer, transaction mode) — ARQUITETURA.md §12.3. ` +
          'A 5432 é exclusiva do caminho de migração com a role movivo_migrator.',
      });
    }

    if (config.DATABASE_PREPARE) {
      ctx.addIssue({
        code: 'custom',
        path: ['DATABASE_PREPARE'],
        message:
          'PgBouncer em transaction mode não suporta prepared statements. ' +
          'DATABASE_PREPARE deve ser false (ADR-003 / ARQUITETURA.md §2).',
      });
    }

    if (config.API_CORS_ORIGINS.includes('*')) {
      ctx.addIssue({
        code: 'custom',
        path: ['API_CORS_ORIGINS'],
        message: 'CORS com "*" é proibido. Liste as origens explicitamente (Sato §9).',
      });
    }

    if (config.PAYMENT_PROVIDER === 'ASAAS' && !config.ASAAS_API_KEY) {
      ctx.addIssue({
        code: 'custom',
        path: ['ASAAS_API_KEY'],
        message: 'é obrigatória quando PAYMENT_PROVIDER=ASAAS',
      });
    }
    if (config.PAYMENT_PROVIDER === 'ASAAS' && !config.ASAAS_WEBHOOK_SECRET) {
      ctx.addIssue({
        code: 'custom',
        path: ['ASAAS_WEBHOOK_SECRET'],
        message: 'é obrigatório quando PAYMENT_PROVIDER=ASAAS',
      });
    }
    if (
      config.PAYMENT_PROVIDER === 'ASAAS' &&
      config.ASAAS_API_URL === 'https://api.asaas.com/v3' &&
      (config.NODE_ENV !== 'production' || config.APP_ENV !== 'production')
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['ASAAS_API_URL'],
        message: 'Asaas real exige NODE_ENV=production e APP_ENV=production',
      });
    }
    if (config.NODE_ENV === 'production' && config.PAYMENT_PROVIDER === 'MOCK') {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENT_PROVIDER'],
        message: 'MOCK é proibido em produção',
      });
    }
  });

export type AppConfig = z.infer<typeof envSchema>;

function describeMissingKey(key: string): string {
  return (SECRET_KEYS as readonly string[]).includes(key) ? `${key}_FILE ou ${key}` : key;
}

export function formatEnvError(error: z.ZodError<unknown>): string {
  const lines = error.issues.map((issue) => {
    const key = issue.path.map(String).join('.') || '(raiz)';
    return `  · ${describeMissingKey(key)}: ${issue.message}`;
  });

  return [
    'Configuração de ambiente inválida — a API não vai subir (fail-fast, TASK-0.3.2).',
    ...lines,
    '',
    'Como resolver:',
    '  1. cp apps/api/.env.example apps/api/.env',
    '  2. pnpm run infra:secrets   (gera os arquivos em secrets/desenvolvimento/, nunca versionados)',
    '  3. pnpm run infra:up',
    'Contrato completo dos segredos: docs/SECURITY.md §2.',
  ].join('\n');
}
