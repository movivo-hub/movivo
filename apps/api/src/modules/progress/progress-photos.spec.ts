import { NotFoundException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';

import type { AccessLinkService } from '../../core/database/access-link.service';
import type { HealthCipherService } from '../../core/database/health-cipher.service';
import type { HealthConsentService } from '../../core/database/health-consent.service';
import type { TenantDatabase } from '../../core/database/tenant-database.service';
import { MonthlyReportController } from './monthly-report.service';
import { loadPhotoPairs } from './progress-photos';

const PIXEL =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

function database(results: unknown[][]) {
  const queue = [...results];
  const query = () => {
    const rows = queue.shift() ?? [];
    const chain: object = new Proxy(
      {},
      {
        get: (_target, prop) =>
          prop === 'then' ? (resolve: (value: unknown) => unknown) => resolve(rows) : () => chain,
      },
    );
    return chain;
  };
  const tx = { select: query };
  return {
    runAsUser: (_userId: string, _role: string, work: (t: typeof tx) => unknown) => work(tx),
  } as unknown as TenantDatabase;
}

const cipher = {
  decryptHealth: vi.fn(async (content: Buffer) => content.toString()),
} as unknown as HealthCipherService;
const consent = (active: boolean) =>
  ({ hasActiveForUser: vi.fn(async () => active) }) as unknown as HealthConsentService;

const row = (id: string, angle: string, format: string, on: string | null) => ({
  id,
  angle,
  format,
  on: on ? new Date(`${on}T12:00:00Z`) : null,
});

describe('fotos de evolução do relatório', () => {
  it('só lê fotos com as autorizações de saúde e de fotos ativas', async () => {
    const none = await loadPhotoPairs(
      { db: database([]), cipher, healthConsent: consent(false) },
      'u1',
      '2026-11-29',
    );
    expect(none).toEqual([]);
    const revoked = await loadPhotoPairs(
      { db: database([[]]), cipher, healthConsent: consent(true) },
      'u1',
      '2026-11-29',
    );
    expect(revoked).toEqual([]);
  });

  it('pareia a primeira foto com a mais recente de cada posição desenhável', async () => {
    const db = database([
      [{ id: 'c1' }],
      [
        row('a-front', 'FRONT', 'jpeg', '2026-09-01'),
        row('a-back', 'BACK', 'png', '2026-09-01'),
        row('a-left', 'LEFT', 'webp', '2026-09-01'),
        row('a-right', 'RIGHT', 'jpeg', '2026-11-20'),
        row('a-front-2', 'FRONT', 'jpeg', '2026-09-10'),
      ],
      [
        row('r-front', 'FRONT', 'jpeg', '2026-11-20'),
        row('r-back', 'BACK', 'png', '2026-11-20'),
        row('r-left', 'LEFT', 'jpeg', '2026-11-20'),
        row('r-right', 'RIGHT', 'jpeg', '2026-11-20'),
        row('r-front-old', 'FRONT', 'jpeg', '2026-10-01'),
      ],
      [{ id: 'a-front', content: Buffer.from(PIXEL) }],
      [
        { id: 'r-front', content: Buffer.from(PIXEL) },
        { id: 'r-back', content: Buffer.from(PIXEL) },
      ],
    ]);
    const pairs = await loadPhotoPairs(
      { db, cipher, healthConsent: consent(true) },
      'u1',
      '2026-11-29',
    );
    expect(pairs).toEqual([
      {
        angle: 'FRONT',
        before: { takenOn: '2026-09-01', dataUri: `data:image/jpeg;base64,${PIXEL}` },
        now: { takenOn: '2026-11-20', dataUri: `data:image/jpeg;base64,${PIXEL}` },
      },
    ]);
  });

  it('não mostra nada quando não há foto nova depois da primeira', async () => {
    const db = database([
      [{ id: 'c1' }],
      [row('a-front', 'FRONT', 'jpeg', '2026-09-01')],
      [row('r-front', 'FRONT', 'jpeg', null)],
    ]);
    const pairs = await loadPhotoPairs(
      { db, cipher, healthConsent: consent(true) },
      'u1',
      '2026-11-29',
    );
    expect(pairs).toEqual([]);
  });
});

describe('rota do PDF do relatório mensal', () => {
  const links = (userId: string | null) =>
    ({
      verify: vi.fn(async () => (userId ? { userId } : null)),
    }) as unknown as AccessLinkService;

  it('gera o PDF com as fotos do próprio aluno', async () => {
    const db = database([
      ...Array.from({ length: 12 }, () => []),
      [{ name: 'Ana Souza' }],
      [{ id: 'c1' }],
      [row('a-front', 'FRONT', 'jpeg', '2026-09-01')],
      [row('r-front', 'FRONT', 'jpeg', '2026-11-20')],
      [{ id: 'a-front', content: Buffer.from(PIXEL) }],
      [{ id: 'r-front', content: Buffer.from(PIXEL) }],
    ]);
    const controller = new MonthlyReportController(db, links('u1'), cipher, consent(true));
    const file = await controller.pdf('token', '2026-11');
    expect(file.getHeaders().type).toBe('application/pdf');
  });

  it('recusa token inválido', async () => {
    const controller = new MonthlyReportController(
      database([]),
      links(null),
      cipher,
      consent(true),
    );
    await expect(controller.pdf('token', '2026-11')).rejects.toBeInstanceOf(NotFoundException);
  });
});
