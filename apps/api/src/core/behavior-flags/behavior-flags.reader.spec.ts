import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BehaviorFlagsReader } from './behavior-flags.reader';

const CACHE_TTL_MS = 30_000;

function setup(rows: { key: string; value: string }[]) {
  const from = vi.fn(async () => rows);
  const tx = { select: vi.fn(() => ({ from })) };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  return { reader: new BehaviorFlagsReader(db as never), db };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('BehaviorFlagsReader', () => {
  it('lê as chaves do banco pelo acesso de sistema', async () => {
    const { reader, db } = setup([{ key: 'conversationContext', value: 'turns' }]);

    await expect(reader.current()).resolves.toEqual({
      ...DEFAULT_BEHAVIOR_FLAGS,
      conversationContext: 'turns',
    });
    expect(db.runAsSystem).toHaveBeenCalledTimes(1);
  });

  it('guarda a leitura por 30 segundos', async () => {
    const { reader, db } = setup([]);

    await reader.current();
    vi.advanceTimersByTime(CACHE_TTL_MS - 1);
    await reader.current();
    expect(db.runAsSystem).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(1);
    await reader.current();
    expect(db.runAsSystem).toHaveBeenCalledTimes(2);
  });

  it('relê o banco depois de invalidar', async () => {
    const { reader, db } = setup([]);

    await reader.current();
    reader.invalidate();
    await reader.current();

    expect(db.runAsSystem).toHaveBeenCalledTimes(2);
  });
});
