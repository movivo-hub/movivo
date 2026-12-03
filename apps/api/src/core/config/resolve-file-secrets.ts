import { readFileSync } from 'node:fs';
import { isAbsolute, resolve } from 'node:path';

export const SECRET_KEYS = [
  'DATABASE_PASSWORD',
  'MIGRATION_DATABASE_PASSWORD',
  'REDIS_PASSWORD',
  'REDIS_SENTINEL_PASSWORD',
  'PGCRYPTO_KEY',
  'HEALTH_CIPHER_KEYRING',
  'VAULT_TOKEN',
  'DATABASE_SSL_CA',
  'MIGRATION_DATABASE_SSL_CA',
  'REDIS_TLS_CA',
  'VAULT_CA',
  'JWT_PRIVATE_KEY',
  'JWT_PUBLIC_KEY',
  'JWT_PUBLIC_KEY_PREVIOUS',
  'DEEPSEEK_API_KEY',
  'OPENAI_API_KEY',
  'ANTHROPIC_API_KEY',
  'GEMINI_API_KEY',
  'EVOLUTION_API_KEY',
  'EVOLUTION_WEBHOOK_TOKEN',
  'ASAAS_API_KEY',
  'ASAAS_WEBHOOK_SECRET',
  'STRAVA_CLIENT_SECRET',
  'STRAVA_WEBHOOK_VERIFY_TOKEN',
  'POSTHOG_PERSONAL_API_KEY',
  'RESEND_API_KEY',
  'GITHUB_TOKEN',
  'GRAFANA_OTLP_TOKEN',
  'DEV_PROFESSIONAL_PASSWORD',
  'GROQ_API_KEY',
] as const;

export type RawEnv = Record<string, string | undefined>;

export interface FileSecretWarning {
  readonly key: string;
  readonly message: string;
}

export interface ResolveFileSecretsResult {
  readonly env: RawEnv;
  readonly warnings: readonly FileSecretWarning[];
}

export class FileSecretError extends Error {
  constructor(
    readonly key: string,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'FileSecretError';
  }
}

export function resolveFileSecrets(
  env: RawEnv,
  keys: readonly string[] = SECRET_KEYS,
): ResolveFileSecretsResult {
  const out: RawEnv = { ...env };
  const warnings: FileSecretWarning[] = [];

  for (const key of keys) {
    const fileKey = `${key}_FILE`;
    const filePath = env[fileKey]?.trim();

    if (!filePath) {
      delete out[fileKey];
      continue;
    }

    const absolutePath = isAbsolute(filePath) ? filePath : resolve(process.cwd(), filePath);

    let raw: string;
    try {
      raw = readFileSync(absolutePath, 'utf8');
    } catch (cause) {
      throw new FileSecretError(
        key,
        `${fileKey} aponta para "${absolutePath}", que não pôde ser lido. ` +
          `Gere os segredos locais com "pnpm run infra:secrets". ` +
          `Fallback para ${key} é proibido (docs/SECURITY.md §2.1.4).`,
        { cause },
      );
    }

    const value = raw.replace(/^\uFEFF/, '').trimEnd();
    if (value.length === 0) {
      throw new FileSecretError(
        key,
        `${fileKey} aponta para "${absolutePath}", mas o arquivo está vazio (docs/SECURITY.md §2.1.6).`,
      );
    }

    if (env[key] !== undefined) {
      warnings.push({
        key,
        message: `${key} e ${fileKey} estão definidos; ${fileKey} tem precedência (docs/SECURITY.md §2.1.7).`,
      });
    }

    out[key] = value;
    delete out[fileKey];
  }

  return { env: out, warnings };
}
