import { migrationPostgresTls } from '../src/core/database/postgres-tls';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { CONSENT_TEXTS } from '@movivo/shared';
import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { loadEnv } from '../src/core/config/load-env';
import { type DrizzleClient } from '../src/core/database/database.module';
import { TenantDatabase } from '../src/core/database/tenant-database.service';
import { ConsentService } from '../src/modules/anamnesis/consent.service';

const { env } = loadEnv();
const apiRoot = process.cwd();

const RUN = Date.now().toString().slice(-8);
const ORIGIN = { ip: '203.0.113.10', userAgent: 'vitest/consent' };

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
const service = new ConsentService(tenant);

const adminClient = postgres({
  host: env.MIGRATION_DATABASE_HOST ?? 'localhost',
  ssl: migrationPostgresTls(env, env.MIGRATION_DATABASE_HOST ?? 'localhost'),
  port: Number(env.MIGRATION_DATABASE_PORT ?? process.env.HOST_POSTGRES_PORT ?? 15432),
  user: 'postgres',
  password: readFileSync(
    resolve(apiRoot, '..', '..', 'secrets', 'desenvolvimento', 'postgres_superuser_password'),
    'utf8',
  ).trimEnd(),
  database: env.DATABASE_NAME ?? 'movivo',

  max: 1,
  idle_timeout: 5,
  onnotice: () => {},
});

async function createSession(suffix: string): Promise<{ id: string; token: string }> {
  const token = `tok-${RUN}-${suffix}`.padEnd(40, 'x');
  const id = await tenant.runAsSystem(async (tx) => {
    const rows = (await tx.execute(
      sql`INSERT INTO anamnesis_sessions (token, expires_at)
          VALUES (${token}, now() + interval '72 hours') RETURNING id`,
    )) as unknown as Array<{ id: string }>;
    return rows[0].id;
  });
  return { id, token };
}

let sessionA: { id: string; token: string };
let sessionB: { id: string; token: string };

beforeAll(async () => {
  sessionA = await createSession('a');
  sessionB = await createSession('b');
}, 60_000);

afterAll(async () => {
  try {
    await adminClient.unsafe(
      `DELETE FROM consents WHERE anamnesis_session_id IN
         (SELECT id FROM anamnesis_sessions WHERE token LIKE 'tok-${RUN}-%')
         OR user_id IN (SELECT id FROM users WHERE phone_number LIKE '+5555${RUN}%');
       DELETE FROM anamnesis_sessions WHERE token LIKE 'tok-${RUN}-%';
       -- \`audit_logs\` é append-only por trigger (imutável até para o superusuário): a revogação
       -- deste teste deixa trilha permanente. O titular auditado não pode ser apagado (LGPD:
       -- exclusão é anonimização, não DELETE) — por isso ele é preservado no teardown.
       DELETE FROM users WHERE phone_number LIKE '+5555${RUN}%'
         AND id NOT IN (SELECT user_id FROM audit_logs WHERE user_id IS NOT NULL
                        UNION SELECT actor_id FROM audit_logs WHERE actor_id IS NOT NULL);`,
    );
  } finally {
    await Promise.all([appClient.end({ timeout: 5 }), adminClient.end({ timeout: 5 })]);
  }
}, 30_000);

async function rowsOf(sessionId: string) {
  return adminClient<
    Array<{
      consent_type: string;
      version: string;
      accepted: boolean;
      revoked_at: Date | null;
      user_id: string | null;
      accepted_at: Date;
      ip_address: string | null;
      user_agent: string | null;
    }>
  >`SELECT consent_type, version, accepted, revoked_at, user_id, accepted_at,
        ip_address::text, user_agent
      FROM consents WHERE anamnesis_session_id = ${sessionId} ORDER BY consent_type`;
}

describe('CONSENT — prova de consentimento LGPD (US-1.2)', () => {
  it('(c) sem consentimento de saúde, o gate do Bloco 2 está FECHADO', async () => {
    await expect(service.hasValidHealthConsent(sessionA.id)).resolves.toBe(false);
  });

  it('(a) registra finalidades de forma INDEPENDENTE (saúde aceito, marketing recusado)', async () => {
    await service.recordForSessionToken(
      sessionA.token,
      [
        { type: 'HEALTH_DATA', version: CONSENT_TEXTS.HEALTH_DATA.version, accepted: true },
        { type: 'MARKETING', version: CONSENT_TEXTS.MARKETING.version, accepted: false },
      ],
      ORIGIN,
    );

    const rows = await rowsOf(sessionA.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.consent_type === 'HEALTH_DATA')?.accepted).toBe(true);
    expect(rows.find((r) => r.consent_type === 'MARKETING')?.accepted).toBe(false);
  });

  it('(c) com saúde aceito, o gate do Bloco 2 ABRE', async () => {
    await expect(service.hasValidHealthConsent(sessionA.id)).resolves.toBe(true);
  });

  it('(b) recusa seguida de aceite atualiza a prova para as circunstancias do aceite', async () => {
    const before = (await rowsOf(sessionA.id)).find((r) => r.consent_type === 'MARKETING');
    if (!before) throw new Error('setup: MARKETING deveria existir antes do reaceite');
    const acceptedAtBefore = before.accepted_at.getTime();

    await service.recordForSessionToken(
      sessionA.token,
      [{ type: 'MARKETING', version: CONSENT_TEXTS.MARKETING.version, accepted: true }],
      { ip: '203.0.113.99', userAgent: 'outro-agente' },
    );

    const rows = await rowsOf(sessionA.id);
    expect(rows).toHaveLength(2);
    const marketing = rows.find((r) => r.consent_type === 'MARKETING');
    if (!marketing) throw new Error('MARKETING deveria continuar existindo');
    expect(marketing.accepted).toBe(true);
    expect(marketing.accepted_at.getTime()).toBeGreaterThanOrEqual(acceptedAtBefore);
    expect(marketing.ip_address).toBe('203.0.113.99/32');
    expect(marketing.user_agent).toBe('outro-agente');
  });

  it('(d) recusa versão divergente da vigente (paridade texto↔versão)', async () => {
    await expect(
      service.recordForSessionToken(
        sessionA.token,
        [{ type: 'HEALTH_DATA', version: 'consent-health-2020-01-v0', accepted: true }],
        ORIGIN,
      ),
    ).rejects.toThrow(/desatualizada/i);
  });

  it('(g) IDOR: token de outra sessão não escreve na sessão A', async () => {
    await service.recordForSessionToken(
      sessionB.token,
      [{ type: 'HEALTH_DATA', version: CONSENT_TEXTS.HEALTH_DATA.version, accepted: true }],
      ORIGIN,
    );

    expect(await rowsOf(sessionA.id)).toHaveLength(2);
    expect(await rowsOf(sessionB.id)).toHaveLength(1);
  });

  it('(g) token inexistente/expirado não registra nada', async () => {
    await expect(
      service.recordForSessionToken(
        'token-que-nao-existe'.padEnd(40, 'z'),
        [{ type: 'HEALTH_DATA', version: CONSENT_TEXTS.HEALTH_DATA.version, accepted: true }],
        ORIGIN,
      ),
    ).rejects.toThrow(/não encontrada|expirada/i);
  });

  it('(f) `movivo_app` NÃO consegue apagar consentimento (append-only)', async () => {
    await expect(
      tenant.runAsToken(
        (tx) => tx.execute(sql`DELETE FROM consents WHERE anamnesis_session_id = ${sessionA.id}`),
        sessionA.token,
      ),
    ).rejects.toThrow();
    expect(await rowsOf(sessionA.id)).toHaveLength(2);
  });

  it('(h) vincula ao titular no submit preservando a prova original', async () => {
    const before = await rowsOf(sessionA.id);
    const acceptedAtBefore = before[0].accepted_at.getTime();

    const userId = await tenant.runAsSystem(async (tx) => {
      const rows = (await tx.execute(
        sql`INSERT INTO users (phone_number, name, email)
            VALUES (${`+5555${RUN}9`}, 'Titular US-1.2', ${`consent-${RUN}9@example.invalid`})
            RETURNING id`,
      )) as unknown as Array<{ id: string }>;
      return rows[0].id;
    });

    await service.linkSessionToUser(sessionA.id, userId);

    const after = await rowsOf(sessionA.id);
    expect(after.every((r) => r.user_id === userId)).toBe(true);
    expect(after[0].accepted_at.getTime()).toBe(acceptedAtBefore);
  });

  it('(e) revogar carimba `revoked_at` sem apagar, e fecha o gate', async () => {
    const [{ id: userId }] = await adminClient<Array<{ id: string }>>`
      SELECT user_id AS id FROM consents WHERE anamnesis_session_id = ${sessionA.id} LIMIT 1`;

    await service.revoke(userId, 'HEALTH_DATA');

    const rows = await rowsOf(sessionA.id);
    expect(rows).toHaveLength(2);
    expect(rows.find((r) => r.consent_type === 'HEALTH_DATA')?.revoked_at).not.toBeNull();
    await expect(service.hasValidHealthConsent(sessionA.id)).resolves.toBe(false);
  });

  it('(i) o titular autoriza as fotos fora da anamnese com prova completa e revoga pelo formulário', async () => {
    const userId = await tenant.runAsSystem(async (tx) => {
      const rows = (await tx.execute(
        sql`INSERT INTO users (phone_number, name, email)
            VALUES (${`+5555${RUN}8`}, 'Titular fotos', ${`consent-${RUN}8@example.invalid`})
            RETURNING id`,
      )) as unknown as Array<{ id: string }>;
      return rows[0].id;
    });

    await expect(
      service.grantForUser(userId, 'BODY_PHOTOS', 'consent-body-photos-2026-10-v1', ORIGIN),
    ).rejects.toThrow(/desatualizada/);
    await expect(
      service.grantForUser(userId, 'BODY_PHOTOS', 'consent-body-photos-2026-12-v2', ORIGIN),
    ).rejects.toThrow(/desatualizada/);

    await service.grantForUser(userId, 'BODY_PHOTOS', CONSENT_TEXTS.BODY_PHOTOS.version, ORIGIN);
    const [granted] = await adminClient<
      Array<{ version: string; ip_address: string; user_agent: string; revoked_at: Date | null }>
    >`SELECT version, host(ip_address) AS ip_address, user_agent, revoked_at
        FROM consents WHERE user_id = ${userId} AND consent_type = 'BODY_PHOTOS'`;
    expect(granted).toEqual({
      version: CONSENT_TEXTS.BODY_PHOTOS.version,
      ip_address: ORIGIN.ip,
      user_agent: ORIGIN.userAgent,
      revoked_at: null,
    });
    await expect(service.acceptedTypesForUser(userId)).resolves.toContain('BODY_PHOTOS');
    const audit = await adminClient<Array<{ action: string }>>`
      SELECT action FROM audit_logs WHERE user_id = ${userId} ORDER BY created_at`;
    expect(audit.map((row) => row.action)).toContain('CONSENT_GRANTED');

    await service.revoke(userId, 'BODY_PHOTOS');
    await expect(service.acceptedTypesForUser(userId)).resolves.not.toContain('BODY_PHOTOS');
    const after = await adminClient<Array<{ action: string }>>`
      SELECT action FROM audit_logs WHERE user_id = ${userId} ORDER BY created_at`;
    expect(after.map((row) => row.action)).toContain('CONSENT_REVOKED');
  });
});
