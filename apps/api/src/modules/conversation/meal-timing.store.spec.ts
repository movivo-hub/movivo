import { describe, expect, it, vi } from 'vitest';

import { MealTimingStore } from './meal-timing.store';

const USER = '11111111-1111-4111-8111-111111111111';

function build() {
  const hashes = new Map<string, Record<string, string>>();
  const redis = {
    hset: vi.fn(async (key: string, field: string, value: string) => {
      hashes.set(key, { ...(hashes.get(key) ?? {}), [field]: value });
      return 1;
    }),
    hgetall: vi.fn(async (key: string) => hashes.get(key) ?? {}),
    expire: vi.fn(async () => 1),
  };
  const keys = { forUser: (_user: string, ...parts: string[]) => parts.join(':') };
  return { store: new MealTimingStore(redis as never, keys as never), redis, hashes };
}

describe('MealTimingStore', () => {
  it('guarda o horário avisado da refeição só para o dia', async () => {
    const { store, redis } = build();
    await store.postpone(USER, '2026-12-13', 'LUNCH', '17:00');
    expect(redis.expire).toHaveBeenCalledWith('meal-timing:2026-12-13', 36 * 3_600);
    expect(await store.delaysOn(USER, '2026-12-13')).toEqual([{ slot: 'LUNCH', at: '17:00' }]);
    expect(await store.delaysOn(USER, '2026-12-14')).toEqual([]);
  });

  it('ignora o que não for refeição e horário válidos', async () => {
    const { store, hashes } = build();
    hashes.set('meal-timing:2026-12-13', { LUNCH: '25:00', BRUNCH: '10:00', DINNER: '21:30' });
    expect(await store.delaysOn(USER, '2026-12-13')).toEqual([{ slot: 'DINNER', at: '21:30' }]);
  });
});
