import { migrationPostgresTls } from '../src/core/database/postgres-tls';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadEnv } from '../src/core/config/load-env';
import { type DrizzleClient } from '../src/core/database/database.module';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { recordLifecycleTransition } from '../src/modules/subscription/subscription-lifecycle';

const { env } = loadEnv();
const RUN = Date.now().toString().slice(-8);

const appClient = postgres({
  host: env.DATABASE_HOST ?? 'localhost',
  ssl: migrationPostgresTls(env, env.DATABASE_HOST ?? 'localhost'),
  port: Number(env.DATABASE_PORT ?? 5433),
  user: env.DATABASE_USER ?? 'movivo_app',
  password: env.DATABASE_PASSWORD,
  database: env.DATABASE_NAME ?? 'movivo',

  max: 3,
  prepare: false,
  idle_timeout: 5,
  onnotice: () => {},
});
const db = drizzle(appClient) as unknown as DrizzleClient;
const tenant = new TenantDatabase(db);

const migratorClient = postgres({
  host: env.MIGRATION_DATABASE_HOST ?? 'localhost',
  ssl: migrationPostgresTls(env, env.MIGRATION_DATABASE_HOST ?? 'localhost'),
  port: Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT ?? 15432),
  user: env.MIGRATION_DATABASE_USER ?? 'movivo_migrator',
  password: env.MIGRATION_DATABASE_PASSWORD,
  database: env.DATABASE_NAME ?? 'movivo',

  max: 1,
  prepare: false,
  idle_timeout: 5,
  onnotice: () => {},
});

let userId = '';
let transitionId = '';

beforeAll(async () => {
  userId = await tenant.runAsSystem(async (tx) => {
    const rows = (await tx.execute(
      sql`INSERT INTO users (phone_number, name, email)
          VALUES (${`+5555${RUN}8`}, 'Titular (teste US-8.3)', ${`titular-${RUN}8@example.invalid`}) RETURNING id`,
    )) as unknown as Array<{ id: string }>;
    return rows[0].id;
  });
}, 30_000);

afterAll(async () => {
  await appClient.end({ timeout: 5 });
  await migratorClient.end({ timeout: 5 });
});

describe('user_status_transitions — append-only imposto no banco (US-8.3)', () => {
  it('INSERT funciona pela role de runtime (a via legítima de emissão)', async () => {
    const rows = await appClient.begin(async (tx) => {
      await tx`SELECT set_config('app.current_role', 'SYSTEM', true)`;
      return tx<{ id: string }[]>`
        INSERT INTO user_status_transitions (user_id, to_status, actor, reason)
        VALUES (${userId}::uuid, 'TRIAL_STARTED', 'SYSTEM', 'teste de integração US-8.3')
        RETURNING id
      `;
    });
    const [row] = rows as unknown as Array<{ id: string }>;
    expect(row?.id).toBeTruthy();
    transitionId = row.id;
  });

  it('UPDATE pela role de runtime é barrado por falta de privilégio (42501)', async () => {
    await expect(
      appClient`UPDATE user_status_transitions SET to_status = 'CONVERTED' WHERE id = ${transitionId}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('DELETE pela role de runtime é barrado por falta de privilégio (42501)', async () => {
    await expect(
      appClient`DELETE FROM user_status_transitions WHERE id = ${transitionId}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('TRUNCATE pela role de runtime é barrado por falta de privilégio (42501)', async () => {
    await expect(appClient`TRUNCATE user_status_transitions`).rejects.toMatchObject({
      code: '42501',
    });
  });

  it('UPDATE pela role de migration (que ainda tem grant) é barrado pelo trigger (55000)', async () => {
    await expect(
      migratorClient`UPDATE user_status_transitions SET to_status = 'CONVERTED' WHERE id = ${transitionId}::uuid`,
    ).rejects.toMatchObject({ code: '55000', message: expect.stringContaining('append-only') });

    const [row] = await migratorClient<{ to_status: string }[]>`
      SELECT to_status FROM user_status_transitions WHERE id = ${transitionId}::uuid
    `;
    expect(row?.to_status).toBe('TRIAL_STARTED');
  });

  it('DELETE pela role de migration é barrado pelo trigger (55000)', async () => {
    await expect(
      migratorClient`DELETE FROM user_status_transitions WHERE id = ${transitionId}::uuid`,
    ).rejects.toMatchObject({ code: '55000' });
  });

  it('a role de runtime não tem o privilégio de UPDATE/DELETE mesmo sem a trigger (segunda barreira)', async () => {
    const rows = await appClient<{ privilege_type: string }[]>`
      SELECT privilege_type FROM information_schema.role_table_grants
      WHERE table_name = 'user_status_transitions'
        AND grantee = current_user
        AND privilege_type IN ('UPDATE', 'DELETE', 'TRUNCATE')
    `;
    expect(rows).toEqual([]);
  });

  it('`from_status` encadeia com o último marco do titular (subconsulta escalar no INSERT)', async () => {
    await tenant.runAsSystem((tx) =>
      recordLifecycleTransition(tx, { userId, toStatus: 'CONVERTED', actor: 'SYSTEM' }),
    );
    const [row] = await migratorClient<{ from_status: string | null }[]>`
      SELECT from_status FROM user_status_transitions
      WHERE user_id = ${userId}::uuid AND to_status = 'CONVERTED' AND actor = 'SYSTEM'
    `;
    expect(row?.from_status).toBe('TRIAL_STARTED');
  });

  it('o backfill é idempotente: o mesmo marco no mesmo instante não duplica linha', async () => {
    const occurredAt = new Date('2026-01-15T12:00:00.000Z');
    for (let attempt = 0; attempt < 2; attempt += 1) {
      await migratorClient`
        INSERT INTO user_status_transitions (user_id, to_status, occurred_at, actor)
        VALUES (${userId}::uuid, 'CONVERTED', ${occurredAt}, 'BACKFILL')
        ON CONFLICT DO NOTHING
      `;
    }
    const [row] = await migratorClient<{ total: number }[]>`
      SELECT count(*)::int AS total FROM user_status_transitions
      WHERE user_id = ${userId}::uuid AND to_status = 'CONVERTED' AND actor = 'BACKFILL'
    `;
    expect(row?.total).toBe(1);
  });
});
