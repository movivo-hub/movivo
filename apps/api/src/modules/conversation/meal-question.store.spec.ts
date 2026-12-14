import { describe, expect, it, vi } from 'vitest';

import { MEAL_QUESTION_TTL_SECONDS, MealQuestionStore } from './meal-question.store';

function build() {
  const lists = new Map<string, string[]>();
  const redis = {
    lrange: vi.fn(async (key: string) => [...(lists.get(key) ?? [])]),
    rpush: vi.fn(async (key: string, value: string) => {
      const list = [...(lists.get(key) ?? []), value];
      lists.set(key, list);
      return list.length;
    }),
    expire: vi.fn().mockResolvedValue(1),
    lrem: vi.fn(async (key: string, _count: number, value: string) => {
      const list = lists.get(key) ?? [];
      const index = list.indexOf(value);
      if (index < 0) return 0;
      list.splice(index, 1);
      return 1;
    }),
  };
  const keys = { forUser: (user: string, ...parts: string[]) => [user, ...parts].join(':') };
  return { store: new MealQuestionStore(redis as never, keys as never), redis, lists };
}

describe('MealQuestionStore', () => {
  it('guarda as perguntas na ordem, com prazo, e devolve a posição', async () => {
    const { store, redis } = build();
    expect(await store.push('u', { logId: 'a', choices: ['LUNCH', 'DINNER'] })).toBe(1);
    expect(await store.push('u', { logId: 'b', choices: ['DINNER'] })).toBe(2);
    expect(redis.expire).toHaveBeenCalledWith('u:meal-log:questions', MEAL_QUESTION_TTL_SECONDS);
    expect(await store.open('u')).toEqual([
      { logId: 'a', choices: ['LUNCH', 'DINNER'] },
      { logId: 'b', choices: ['DINNER'] },
    ]);
  });

  it('tira só a pergunta pedida, uma vez', async () => {
    const { store } = build();
    await store.push('u', { logId: 'a', choices: ['LUNCH'] });
    await store.push('u', { logId: 'b', choices: ['DINNER'] });
    expect(await store.take('u', 'b')).toEqual({ logId: 'b', choices: ['DINNER'] });
    expect(await store.take('u', 'b')).toBeNull();
    expect(await store.open('u')).toEqual([{ logId: 'a', choices: ['LUNCH'] }]);
  });

  it('ignora entrada corrompida e não tira o que outro processo já tirou', async () => {
    const { store, lists, redis } = build();
    lists.set('u:meal-log:questions', [
      'não é json',
      JSON.stringify({ logId: 'x', choices: ['NAO_EXISTE'] }),
      JSON.stringify({ logId: 'a', choices: ['LUNCH'] }),
    ]);
    expect(await store.open('u')).toEqual([{ logId: 'a', choices: ['LUNCH'] }]);
    redis.lrem.mockResolvedValueOnce(0);
    expect(await store.take('u', 'a')).toBeNull();
  });
});
