import { migrationPostgresTls } from '../src/core/database/postgres-tls';
import postgres from 'postgres';
import { afterAll, describe, expect, it } from 'vitest';

import { loadEnv } from '../src/core/config/load-env';

const { env } = loadEnv();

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

const ROLLBACK = new Error('rollback proposital do teste');

afterAll(async () => {
  await migratorClient.end();
});

describe('partners — fechamento em 10.000 bps imposto pelo banco (US-8.7 / TASK-8.9.2)', () => {
  it('o cap table vigente semeado fecha exatamente 10.000 bps', async () => {
    const [row] = await migratorClient<{ total: number }[]>`
      SELECT coalesce(sum(share_basis_points), 0)::int AS total
      FROM public.partners WHERE valid_to IS NULL
    `;
    expect(row?.total).toBe(10000);
  });

  it('sócio novo sem fechar a participação de ninguém é rejeitado NO COMMIT', async () => {
    await expect(
      migratorClient.begin(async (tx) => {
        await tx`
          INSERT INTO public.partners (name, share_basis_points, valid_from)
          VALUES ('Sócio de teste', 500, '2026-08-13')
        `;
      }),
    ).rejects.toMatchObject({ code: '23514' });

    const [row] = await migratorClient<{ total: number; n: number }[]>`
      SELECT coalesce(sum(share_basis_points), 0)::int AS total, count(*)::int AS n
      FROM public.partners WHERE valid_to IS NULL
    `;
    expect(row?.total).toBe(10000);
    expect(row?.n).toBe(4);
  });

  it('fechar uma vigência sem abrir a substituta também é rejeitado no commit', async () => {
    await expect(
      migratorClient.begin(async (tx) => {
        await tx`
          UPDATE public.partners SET valid_to = '2026-08-13'
          WHERE id = (
            SELECT id FROM public.partners WHERE valid_to IS NULL
            ORDER BY share_basis_points DESC LIMIT 1
          )
        `;
      }),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('a troca completa passa pelo estado intermediário inválido e o estado final válido é aceito', async () => {
    await expect(
      migratorClient.begin(async (tx) => {
        await tx`UPDATE public.partners SET valid_to = '2026-08-13' WHERE valid_to IS NULL`;
        await tx`
          INSERT INTO public.partners (name, share_basis_points, valid_from)
          VALUES ('Sócio A de teste', 6000, '2026-08-13'), ('Sócio B de teste', 4000, '2026-08-13')
        `;
        await tx`SET CONSTRAINTS trg_partners_share_total IMMEDIATE`;
        throw ROLLBACK;
      }),
    ).rejects.toBe(ROLLBACK);

    const [row] = await migratorClient<{ total: number; n: number }[]>`
      SELECT coalesce(sum(share_basis_points), 0)::int AS total, count(*)::int AS n
      FROM public.partners WHERE valid_to IS NULL
    `;
    expect(row?.total).toBe(10000);
    expect(row?.n).toBe(4);
  });
});
