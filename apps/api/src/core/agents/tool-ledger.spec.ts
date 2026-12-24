import { describe, expect, it, vi } from 'vitest';

import { RedisKeyBuilder } from '../redis';
import { RedisToolLedger } from './tool-ledger';

const USER = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';

function fakeRedis(options: { failure?: Error; empty?: boolean } = {}) {
  const store = new Map<string, number>();
  const set = (key: string, value: unknown) => {
    if (store.has(key)) return null;
    store.set(key, Number(value));
    return 'OK';
  };
  const multi = () => {
    const replies: [Error | null, unknown][] = [];
    const chain = {
      set: (key: string, value: unknown) => {
        replies.push([null, set(key, value)]);
        return chain;
      },
      incr: (key: string) => {
        store.set(key, (store.get(key) ?? 0) + 1);
        replies.push([options.failure ?? null, store.get(key)]);
        return chain;
      },
      exec: async () => (options.empty ? null : replies),
    };
    return chain;
  };
  const del = async (key: string) => Number(store.delete(key));
  return { store, client: { set: vi.fn(async (k: string, v: unknown) => set(k, v)), del, multi } };
}

function ledger(options: Parameters<typeof fakeRedis>[0] = {}) {
  const redis = fakeRedis(options);
  const service = new RedisToolLedger(redis.client as never, new RedisKeyBuilder('movivo'));
  return { redis, ledger: service.forStudent(USER) };
}

describe('registro das ferramentas do agente no Redis', () => {
  it('só o primeiro pedido com a mesma chave é aceito, em chave do aluno e sem o valor cru', async () => {
    const { ledger: tools, redis } = ledger();
    expect(await tools.claim('corr:call_1', 60)).toBe(true);
    expect(await tools.claim('corr:call_1', 60)).toBe(false);
    const [key = ''] = [...redis.store.keys()];
    expect(key).toMatch(new RegExp(`^movivo:u:${USER}:agent-tools:claim:[0-9a-f]{64}$`));
    expect(redis.client.set).toHaveBeenCalledWith(key, '1', 'EX', 60, 'NX');
  });

  it('chave liberada pode ser pedida de novo', async () => {
    const { ledger: tools } = ledger();
    await tools.claim('repeat:x', 60);
    await tools.release('repeat:x');
    expect(await tools.claim('repeat:x', 60)).toBe(true);
  });

  it('a cota aceita até o limite e recusa a partir dele', async () => {
    const { ledger: tools } = ledger();
    const spent = [];
    for (let i = 0; i < 3; i += 1) spent.push(await tools.spend('writes', 2, 3_600));
    expect(spent).toEqual([true, true, false]);
  });

  it('falha do Redis não vira cota livre', async () => {
    await expect(
      ledger({ failure: new Error('fora') }).ledger.spend('writes', 2, 60),
    ).rejects.toThrow('fora');
    await expect(ledger({ empty: true }).ledger.spend('writes', 2, 60)).rejects.toThrow(
      'sem resposta do Redis',
    );
  });
});
