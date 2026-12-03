import { drizzle } from 'drizzle-orm/postgres-js';
import argon2 from 'argon2';
import postgres from 'postgres';
import { migrationPostgresTls } from './postgres-tls';

import { loadEnv } from '../config/load-env';
import { staff, users } from './schema';
import { seedDevMethodology } from './seed-methodology';

const { env } = loadEnv();

const host = env.MIGRATION_DATABASE_HOST ?? env.DATABASE_HOST;
const port = Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT);
const user = env.MIGRATION_DATABASE_USER ?? 'movivo_migrator';
const password = env.MIGRATION_DATABASE_PASSWORD;
const database = env.DATABASE_NAME;

if (!host || !Number.isFinite(port) || !user || !password || !database) {
  throw new Error(
    '[db:seed] Configuração incompleta. Defina MIGRATION_DATABASE_* em apps/api/.env (ver .env.example).',
  );
}

const SEED_USERS = [
  {
    phoneNumber: '+5555000000001',
    name: 'Dev Um (sintético)',
    email: 'dev-um@example.invalid',
    whatsappName: 'Dev Um',
    status: 'TRIAL' as const,
    requiresProfessionalReview: false,
  },
  {
    phoneNumber: '+5555000000002',
    name: 'Dev Dois (sintético)',
    email: 'dev-dois@example.invalid',
    whatsappName: 'Dev Dois',
    status: 'ONBOARDING' as const,
    requiresProfessionalReview: true,
  },
];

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

    const inserted = await db
      .insert(users)
      .values(
        SEED_USERS.map((seedUser) => ({
          ...seedUser,
          trialStartedAt: seedUser.status === 'TRIAL' ? new Date() : null,
          trialEndsAt:
            seedUser.status === 'TRIAL' ? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000) : null,
        })),
      )
      .onConflictDoNothing({ target: users.phoneNumber })
      .returning({ id: users.id });

    const rows = await client<{ total: number }[]>`
      SELECT count(*)::int AS total FROM users WHERE role = 'USER'
    `;
    const total = rows[0]?.total ?? 0;

    const devPassword = env.DEV_PROFESSIONAL_PASSWORD;
    if (devPassword) {
      const passwordHash = await argon2.hash(devPassword, { type: argon2.argon2id });
      await db
        .insert(staff)
        .values({
          phoneNumber: '+5555000000099',
          name: 'Profissional CREF Dev (sintetico)',
          email: 'cref-dev@example.invalid',
          status: 'ACTIVE',
          role: 'PROFESSIONAL',
          passwordHash,
          councilNumber: '000000-G',
          councilRegion: 'ZZ',
          councilActive: true,
        })
        .onConflictDoNothing({ target: staff.email });
      console.log('[db:seed] Conta CREF sintetica provisionada.');
    } else {
      console.warn('[db:seed] DEV_PROFESSIONAL_PASSWORD_FILE ausente; conta CREF dev ignorada.');
    }

    if (devPassword) {
      const adminPasswordHash = await argon2.hash(devPassword, { type: argon2.argon2id });
      await db
        .insert(staff)
        .values({
          phoneNumber: '+5555000000098',
          name: 'Fundador Admin Dev (sintetico)',
          email: 'admin-dev@example.invalid',
          status: 'ACTIVE',
          role: 'ADMIN',
          passwordHash: adminPasswordHash,
        })
        .onConflictDoNothing({ target: staff.email });
      console.log('[db:seed] Conta ADMIN sintetica provisionada.');
    }

    console.log(
      `[db:seed] ${inserted.length} usuário(s) inserido(s) nesta execução; ` +
        `${total} no total (idempotente: reexecutar não duplica).`,
    );

    const methodologyDomains = await seedDevMethodology(db);
    console.log(
      `[db:seed] Metodologia de desenvolvimento (fictícia): ${methodologyDomains} domínio(s) publicados.`,
    );

    if (total !== SEED_USERS.length) {
      console.warn(
        `[db:seed] Aviso: total (${total}) difere do seed (${SEED_USERS.length}). ` +
          'Provavelmente há dados de desenvolvimento além do seed — ok em dev.',
      );
    }
  } finally {
    await client.end({ timeout: 5 });
  }
}

if (env.NODE_ENV === 'production' || env.APP_ENV === 'production') {
  throw new Error('[db:seed] Recusado: seed não roda em produção.');
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
