import { CONSENT_TEXTS } from '@movivo/shared';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { describe, expect, it, vi } from 'vitest';

import { type TenantDatabase, type TenantTransaction } from '../../core/database';
import { ConsentService } from './consent.service';

const ORIGIN = { ip: '203.0.113.7', userAgent: 'vitest' };
const SESSION = '11111111-1111-4111-8111-111111111111';
const USER = '22222222-2222-4222-8222-222222222222';

function makeTx(rows: unknown[] = [], executed: unknown[] = []): TenantTransaction {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'limit', 'insert', 'values', 'set', 'update']) {
    chain[m] = vi.fn(() => chain);
  }
  chain.onConflictDoUpdate = vi.fn(() => Promise.resolve(rows));
  chain.execute = vi.fn((command: unknown) => {
    executed.push(command);
    return Promise.resolve(rows);
  });
  chain.then = (resolve: (v: unknown) => unknown) => resolve(rows);
  return chain as unknown as TenantTransaction;
}

function makeDb(rows: unknown[] = []) {
  const executed: unknown[] = [];
  const run = vi.fn((cb: (tx: TenantTransaction) => Promise<unknown>) =>
    cb(makeTx(rows, executed)),
  );
  const runScoped = vi.fn((_id: string, cb: (tx: TenantTransaction) => Promise<unknown>) =>
    cb(makeTx(rows, executed)),
  );
  return {
    db: {
      runAsToken: run,
      runAsTokenScoped: runScoped,
      runAsSystem: run,
      runAsUser: vi.fn((_u: string, _r: string, cb: (tx: TenantTransaction) => Promise<unknown>) =>
        cb(makeTx(rows, executed)),
      ),
    } as unknown as TenantDatabase,
    run,
    runScoped,
    executed,
  };
}

describe('ConsentService', () => {
  it('recusa versão divergente da vigente ANTES de tocar o banco', async () => {
    const { db, run } = makeDb();
    const svc = new ConsentService(db);

    await expect(
      svc.recordForSessionToken(
        'tok',
        [{ type: 'HEALTH_DATA', version: 'consent-health-1999-01-v0', accepted: true }],
        ORIGIN,
      ),
    ).rejects.toThrow(/desatualizada/i);

    expect(run).not.toHaveBeenCalled();
  });

  it('registra o aceite da versão beta exibida sem gate de aprovação jurídica', async () => {
    const { db, run, executed } = makeDb([{ id: SESSION }]);
    const svc = new ConsentService(db);

    await expect(
      svc.recordForSessionToken(
        'tok',
        [
          {
            type: 'TERMS_OF_SERVICE',
            version: CONSENT_TEXTS.TERMS_OF_SERVICE.version,
            accepted: true,
          },
          { type: 'HEALTH_DATA', version: CONSENT_TEXTS.HEALTH_DATA.version, accepted: true },
        ],
        ORIGIN,
      ),
    ).resolves.toBeUndefined();
    expect(run).toHaveBeenCalled();
    expect(executed).toHaveLength(2);
  });

  it('preserva o registro independente de marketing e recusa dos Termos', async () => {
    const { db } = makeDb([{ id: SESSION }]);
    const svc = new ConsentService(db);

    await expect(
      svc.recordForSessionToken(
        'tok',
        [
          { type: 'MARKETING', version: CONSENT_TEXTS.MARKETING.version, accepted: false },
          {
            type: 'TERMS_OF_SERVICE',
            version: CONSENT_TEXTS.TERMS_OF_SERVICE.version,
            accepted: false,
          },
        ],
        ORIGIN,
      ),
    ).resolves.toBeUndefined();
  });

  it('reconhece o aceite da versão exibida e ignora versão antiga', async () => {
    const svc = new ConsentService(
      makeDb([
        { type: 'TERMS_OF_SERVICE', version: CONSENT_TEXTS.TERMS_OF_SERVICE.version },
        { type: 'HEALTH_DATA', version: CONSENT_TEXTS.HEALTH_DATA.version },
        { type: 'TERMS_OF_SERVICE', version: 'terms-2026-08-v2' },
      ]).db,
    );
    await expect(svc.acceptedTypesForSession(SESSION)).resolves.toEqual([
      'TERMS_OF_SERVICE',
      'HEALTH_DATA',
    ]);
  });

  it('hasValidHealthConsent é false quando não há linha e true quando há', async () => {
    const svc = new ConsentService(makeDb([]).db);
    await expect(svc.hasValidHealthConsent(SESSION)).resolves.toBe(false);

    const svcWith = new ConsentService(makeDb([{ id: 'c1' }]).db);
    await expect(svcWith.hasValidHealthConsent(SESSION)).resolves.toBe(true);
  });

  it('grantForUser registra as fotos do corpo no contexto do titular, com IP e navegador', async () => {
    const { db, executed } = makeDb();
    const svc = new ConsentService(db);

    await svc.grantForUser(USER, 'BODY_PHOTOS', CONSENT_TEXTS.BODY_PHOTOS.version, ORIGIN);

    expect(db.runAsUser).toHaveBeenCalledWith(USER, 'USER', expect.any(Function));
    const params = new PgDialect().sqlToQuery(executed[0] as SQL).params;
    expect(params).toEqual([
      USER,
      'BODY_PHOTOS',
      CONSENT_TEXTS.BODY_PHOTOS.version,
      ORIGIN.userAgent,
      ORIGIN.ip,
    ]);
  });

  it('grantForUser recusa a versão antiga do termo de fotos antes de tocar o banco', async () => {
    const { db } = makeDb();
    const svc = new ConsentService(db);

    await expect(
      svc.grantForUser(USER, 'BODY_PHOTOS', 'body-photos-1999-01-v0', ORIGIN),
    ).rejects.toThrow(/desatualizada/i);

    expect(db.runAsUser).not.toHaveBeenCalled();
  });

  it('revoke roda no contexto do próprio titular (RLS por user_id)', async () => {
    const { db } = makeDb();
    const svc = new ConsentService(db);

    await svc.revoke(USER, 'HEALTH_DATA');

    expect(db.runAsUser).toHaveBeenCalledWith(USER, 'USER', expect.any(Function));
  });

  it('RECUSA a revogação de AI_DISCLOSURE — é ciência, não autorização (Alexandre §5.4)', async () => {
    const { db } = makeDb();
    const svc = new ConsentService(db);

    await expect(svc.revoke(USER, 'AI_DISCLOSURE')).rejects.toThrow(/não é revogável/i);
    expect(db.runAsUser).not.toHaveBeenCalled();
  });

  it('RECUSA a revogação dos Termos (equivale a cancelar a assinatura)', async () => {
    const { db } = makeDb();
    const svc = new ConsentService(db);
    await expect(svc.revoke(USER, 'TERMS_OF_SERVICE')).rejects.toThrow(/não é revogável/i);
  });

  it('linkSessionToUser roda como SYSTEM (a linha ainda não tem titular)', async () => {
    const { db, run } = makeDb();
    const svc = new ConsentService(db);

    await svc.linkSessionToUser(SESSION, USER);

    expect(run).toHaveBeenCalled();
  });
});
