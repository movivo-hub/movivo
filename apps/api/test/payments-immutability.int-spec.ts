import { migrationPostgresTls } from '../src/core/database/postgres-tls';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadEnv } from '../src/core/config/load-env';

const { env } = loadEnv();
const RUN = Date.now().toString().slice(-8);
const GATEWAY = `MOCK_TEST_${RUN}`;
const EVENT_ID = `evt_${RUN}`;

const appClient = postgres({
  host: env.DATABASE_HOST ?? 'localhost',
  ssl: migrationPostgresTls(env, env.DATABASE_HOST ?? 'localhost'),
  port: Number(env.DATABASE_PORT ?? 5433),
  user: env.DATABASE_USER ?? 'movivo_app',
  password: env.DATABASE_PASSWORD,
  database: env.DATABASE_NAME ?? 'movivo',

  max: 2,
  prepare: false,
  idle_timeout: 5,
  onnotice: () => {},
});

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

let paymentId: string;

beforeAll(async () => {
  const [row] = await migratorClient<{ id: string }[]>`
    INSERT INTO public.payments
      (gateway, gateway_event_id, status, amount_cents, net_amount_cents, occurred_at, raw_payload)
    VALUES (${GATEWAY}, ${EVENT_ID}, 'SETTLED', 3900, 3750, now(), ${'{"seed":true}'}::jsonb)
    RETURNING id
  `;
  if (!row) throw new Error('Falha ao inserir a liquidação de teste.');
  paymentId = row.id;
});

afterAll(async () => {
  await migratorClient`ALTER TABLE public.payments DISABLE TRIGGER trg_payments_immutable`;
  await migratorClient`DELETE FROM public.payments WHERE gateway = ${GATEWAY}`;
  await migratorClient`ALTER TABLE public.payments ENABLE TRIGGER trg_payments_immutable`;
  await Promise.all([appClient.end(), migratorClient.end()]);
});

describe('payments — idempotência pela UNIQUE do banco (US-8.5 / TASK-8.5.1)', () => {
  it('reentrega do mesmo evento pelo gateway não cria segunda linha', async () => {
    for (let attempt = 0; attempt < 4; attempt += 1) {
      await expect(
        migratorClient`
          INSERT INTO public.payments
            (gateway, gateway_event_id, status, amount_cents, net_amount_cents, occurred_at, raw_payload)
          VALUES (${GATEWAY}, ${EVENT_ID}, 'SETTLED', 3900, 3750, now(), ${'{}'}::jsonb)
        `,
      ).rejects.toMatchObject({ code: '23505' });
    }

    const [row] = await migratorClient<{ total: number; amount: number }[]>`
      SELECT count(*)::int AS total, coalesce(sum(amount_cents), 0)::int AS amount
      FROM public.payments WHERE gateway = ${GATEWAY}
    `;
    expect(row?.total).toBe(1);
    expect(row?.amount).toBe(3900);
  });

  it('o MESMO event_id em outro gateway é outro evento e entra', async () => {
    await expect(
      migratorClient`
        INSERT INTO public.payments
          (gateway, gateway_event_id, status, amount_cents, net_amount_cents, occurred_at, raw_payload)
        VALUES (${GATEWAY + '_B'}, ${EVENT_ID}, 'SETTLED', 100, 100, now(), ${'{}'}::jsonb)
      `,
    ).resolves.toBeDefined();
    await migratorClient`ALTER TABLE public.payments DISABLE TRIGGER trg_payments_immutable`;
    await migratorClient`DELETE FROM public.payments WHERE gateway = ${GATEWAY + '_B'}`;
    await migratorClient`ALTER TABLE public.payments ENABLE TRIGGER trg_payments_immutable`;
  });
});

describe('payments append-only (US-8.5 / TASK-8.5.1)', () => {
  it('a role de runtime não consegue alterar nem apagar uma liquidação', async () => {
    await expect(
      appClient`UPDATE public.payments SET amount_cents = 1 WHERE id = ${paymentId}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
    await expect(
      appClient`DELETE FROM public.payments WHERE id = ${paymentId}::uuid`,
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('o trigger barra a alteração mesmo para quem ainda tem o privilégio', async () => {
    await expect(
      migratorClient`UPDATE public.payments SET amount_cents = 1 WHERE id = ${paymentId}::uuid`,
    ).rejects.toMatchObject({ code: '55000' });

    const [row] = await migratorClient<{ amount_cents: number }[]>`
      SELECT amount_cents FROM public.payments WHERE id = ${paymentId}::uuid
    `;
    expect(row?.amount_cents).toBe(3900);
  });

  it('estorno é linha NOVA de sinal contrário; a original fica intacta e a soma sai líquida', async () => {
    await expect(
      appClient.begin(async (tx) => {
        await tx`SELECT set_config('app.current_role', 'SYSTEM', true)`;
        return tx`
          INSERT INTO public.payments
            (gateway, gateway_event_id, status, amount_cents, net_amount_cents, occurred_at, raw_payload)
          VALUES (${GATEWAY}, ${EVENT_ID + '_refund'}, 'REFUNDED', -3900, -3750, now(), '{}'::jsonb)
        `;
      }),
    ).resolves.toBeDefined();

    const [row] = await migratorClient<{ total: number; amount: number; original: number }[]>`
      SELECT
        count(*)::int AS total,
        coalesce(sum(amount_cents), 0)::int AS amount,
        (SELECT amount_cents FROM public.payments WHERE id = ${paymentId}::uuid) AS original
      FROM public.payments WHERE gateway = ${GATEWAY}
    `;
    expect(row?.total).toBe(2);
    expect(row?.amount).toBe(0);
    expect(row?.original).toBe(3900);
  });
});
