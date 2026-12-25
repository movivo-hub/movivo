import { describe, expect, it, vi } from 'vitest';

import { MealTrailStore } from './meal-trail.store';

describe('MealTrailStore', () => {
  it('guarda cada rastro com o próprio prazo e apaga só o pedido', async () => {
    const values = new Map<string, string>();
    const redis = {
      get: vi.fn(async (key: string) => values.get(key) ?? null),
      set: vi.fn(async (key: string, value: string) => values.set(key, value)),
      del: vi.fn(async (key: string) => values.delete(key)),
    };
    const keys = { forUser: (user: string, ...parts: string[]) => [user, ...parts].join(':') };
    const trail = new MealTrailStore(redis as never, keys as never);
    await trail.mark('ana', 'last', 'log-1');
    await trail.mark('ana', 'just-logged', 'log-1');
    expect(redis.set.mock.calls).toEqual([
      ['ana:meal-log:last', 'log-1', 'EX', 7_200],
      ['ana:meal-log:just-logged', 'log-1', 'EX', 2_700],
    ]);
    await trail.clear('ana', 'last');
    expect(await trail.read('ana', 'last')).toBeNull();
    expect(await trail.read('ana', 'just-logged')).toBe('log-1');
  });
});
