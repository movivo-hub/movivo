import { defineConfig } from 'drizzle-kit';
import { migrationPostgresTls } from './src/core/database/postgres-tls';

import { loadEnv } from './src/core/config/load-env';

const { env } = loadEnv();

const host = env.MIGRATION_DATABASE_HOST ?? env.DATABASE_HOST;
const port = env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT;
const user = env.MIGRATION_DATABASE_USER ?? 'movivo_migrator';
const password = env.MIGRATION_DATABASE_PASSWORD;
const database = env.DATABASE_NAME;

function required(name: string, value: string | undefined): string {
  if (value === undefined || value === '') {
    throw new Error(
      `[drizzle.config] ${name} ausente. A migração usa conexão DIRETA ao Postgres ` +
        `(não o PgBouncer da 5433) com a role movivo_migrator. ` +
        `Defina MIGRATION_DATABASE_* em apps/api/.env — ver .env.example e README.`,
    );
  }
  return value;
}

if (port !== undefined && Number(port) === 5433) {
  throw new Error(
    '[drizzle.config] MIGRATION_DATABASE_PORT aponta para 5433 (PgBouncer). ' +
      'A migração exige conexão direta ao Postgres — ver o cabeçalho deste arquivo.',
  );
}

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/core/database/schema/index.ts',
  out: './drizzle',
  casing: 'snake_case',
  dbCredentials: {
    host: required('MIGRATION_DATABASE_HOST', host),
    port: Number(required('MIGRATION_DATABASE_PORT', port)),
    user: required('MIGRATION_DATABASE_USER', user),
    password: required('MIGRATION_DATABASE_PASSWORD', password),
    database: required('DATABASE_NAME', database),
    ssl: migrationPostgresTls(env, host),
  },
  verbose: true,
  strict: true,
});
