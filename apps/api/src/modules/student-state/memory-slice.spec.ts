import { describe, expect, it, vi } from 'vitest';

import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { MEMORY_USE_INTERVAL_MS, memoriesDueForUse, readMemorySlice } from './memory-slice';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-17T01:30:00Z');
const CLOCK = { now: NOW, timezone: 'America/Sao_Paulo' };
const HOUR_MS = 60 * 60 * 1000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

interface Row {
  id: string;
  kind: string;
  content: Buffer;
  importance: number;
  recordedAt: Date;
  lastUsedAt: Date | null;
}

const row = (id: string, kind: string, lastUsedAt: Date | null): Row => ({
  id,
  kind,
  content: Buffer.from(`texto ${id}`),
  importance: 2,
  recordedAt: new Date('2026-12-10T12:00:00Z'),
  lastUsedAt,
});

function fakeTx(rows: Row[]) {
  const set = vi.fn(() => ({ where: vi.fn(async () => undefined) }));
  const update = vi.fn(() => ({ set }));
  const limit = vi.fn(async () => rows);
  const tx = {
    select: () => ({ from: () => ({ where: () => ({ orderBy: () => ({ limit }) }) }) }),
    update,
  } as unknown as TenantTransaction;
  return { tx, update, set };
}

const decrypt = async (content: Buffer) => content.toString();

describe('memoriesDueForUse', () => {
  it('marca memória nunca usada ou usada há 24 horas ou mais, e não a usada há menos', () => {
    expect(
      memoriesDueForUse(
        [
          { id: 'nunca', lastUsedAt: null },
          { id: 'ontem', lastUsedAt: ago(MEMORY_USE_INTERVAL_MS) },
          { id: 'hoje', lastUsedAt: ago(MEMORY_USE_INTERVAL_MS - HOUR_MS) },
        ],
        NOW,
      ),
    ).toEqual(['nunca', 'ontem']);
  });
});

describe('readMemorySlice', () => {
  it('entrega as memórias e grava o uso só das que não foram usadas no último dia', async () => {
    const { tx, update, set } = fakeTx([
      row('a', 'ROUTINE', null),
      row('b', 'PREFERENCE', ago(HOUR_MS)),
      row('c', 'HEALTH_CONTEXT', null),
    ]);

    await expect(readMemorySlice(tx, USER_ID, CLOCK, false, decrypt)).resolves.toEqual({
      items: [
        { kind: 'ROUTINE', importance: 2, since: '2026-12-10', text: 'texto a' },
        { kind: 'PREFERENCE', importance: 2, since: '2026-12-10', text: 'texto b' },
      ],
    });
    expect(update).toHaveBeenCalledOnce();
    expect(set).toHaveBeenCalledWith({ lastUsedAt: NOW });
  });

  it('não escreve nada quando todas já foram usadas no mesmo dia', async () => {
    const { tx, update } = fakeTx([row('a', 'ROUTINE', ago(HOUR_MS))]);

    await readMemorySlice(tx, USER_ID, CLOCK, true, decrypt);

    expect(update).not.toHaveBeenCalled();
  });

  it('com consentimento de saúde, entrega e marca a memória de saúde', async () => {
    const { tx, update } = fakeTx([row('c', 'HEALTH_CONTEXT', null)]);

    const slice = await readMemorySlice(tx, USER_ID, CLOCK, true, decrypt);

    expect(slice.items).toHaveLength(1);
    expect(update).toHaveBeenCalledOnce();
  });
});
