import { asc } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { migrationPostgresTls } from './postgres-tls';

import { loadEnv } from '../config/load-env';
import {
  type LifecycleMarker,
  recordLifecycleTransition,
} from '../../modules/subscription/subscription-lifecycle';
import type { TenantTransaction } from './tenant-database.service';
import { subscriptions } from './schema';

const { env } = loadEnv();

const host = env.MIGRATION_DATABASE_HOST ?? env.DATABASE_HOST;
const port = Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT);
const user = env.MIGRATION_DATABASE_USER ?? 'movivo_migrator';
const password = env.MIGRATION_DATABASE_PASSWORD;
const database = env.DATABASE_NAME;

if (!host || !Number.isFinite(port) || !user || !password || !database) {
  throw new Error(
    '[db:backfill-transitions] Configuração incompleta. Defina MIGRATION_DATABASE_* em apps/api/.env.',
  );
}

async function main(): Promise<void> {
  const client = postgres({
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
    const db = drizzle(client);
    const rows = await db
      .select({
        userId: subscriptions.userId,
        createdAt: subscriptions.createdAt,
        currentPeriodStart: subscriptions.currentPeriodStart,
        canceledAt: subscriptions.canceledAt,
      })
      .from(subscriptions)
      .orderBy(asc(subscriptions.createdAt));

    let written = 0;
    for (const row of rows) {
      const markers: ReadonlyArray<[LifecycleMarker, Date | null]> = [
        ['TRIAL_STARTED', row.createdAt],
        ['CONVERTED', row.currentPeriodStart],
        ['CANCELED', row.canceledAt],
      ];

      for (const [toStatus, occurredAt] of markers) {
        if (!occurredAt) continue;
        await db.transaction(async (tx) => {
          await recordLifecycleTransition(tx as unknown as TenantTransaction, {
            userId: row.userId,
            toStatus,
            actor: 'BACKFILL',
            occurredAt,
            reason: 'reconstruido de subscriptions',
          });
        });
        written += 1;
      }
    }

    console.warn(
      `[db:backfill-transitions] ${rows.length} assinatura(s) varrida(s), ` +
        `${written} marco(s) tentado(s) (duplicatas ignoradas por ON CONFLICT).`,
    );
  } finally {
    await client.end({ timeout: 5 });
  }
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
