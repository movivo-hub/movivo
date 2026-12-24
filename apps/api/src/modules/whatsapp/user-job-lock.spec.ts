import { Redis } from 'ioredis';
import { describe, expect, it } from 'vitest';

import { RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { DEFAULT_LOCK_TTL_MS, UserJobLock } from './user-job-lock';

const USER_A = '11111111-1111-4111-8111-111111111111';
const USER_B = '22222222-2222-4222-8222-222222222222';

function fakeRedis(): Redis {
  const store = new Map<string, string>();
  return {
    async set(key: string, value: string, ..._rest: unknown[]) {
      if (store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    },
    async eval(_script: string, _numKeys: number, key: string, token: string) {
      if (store.get(key) === token) {
        store.delete(key);
        return 1;
      }
      return 0;
    },
  } as unknown as Redis;
}

function makeLock(): UserJobLock {
  return new UserJobLock(fakeRedis(), new RedisKeyBuilder('movivo'));
}

describe('UserJobLock', () => {
  it('impede aquisição paralela do mesmo usuário', async () => {
    const lock = makeLock();
    const first = await lock.acquire(USER_A);
    expect(first).not.toBeNull();
    expect(await lock.acquire(USER_A)).toBeNull();
  });

  it('readquire após release', async () => {
    const lock = makeLock();
    const token = await lock.acquire(USER_A);
    expect(token).not.toBeNull();
    await lock.release(USER_A, token as string);
    expect(await lock.acquire(USER_A)).not.toBeNull();
  });

  it('não libera o lock de outra execução (token diferente)', async () => {
    const lock = makeLock();
    await lock.acquire(USER_A);
    await lock.release(USER_A, 'token-errado');
    expect(await lock.acquire(USER_A)).toBeNull();
  });

  it('locks de usuários distintos são independentes', async () => {
    const lock = makeLock();
    expect(await lock.acquire(USER_A)).not.toBeNull();
    expect(await lock.acquire(USER_B)).not.toBeNull();
  });

  it('renova só a trava de quem a tem', async () => {
    const calls: unknown[][] = [];
    const redis = {
      eval: async (...args: unknown[]) => {
        calls.push(args);
        return 1;
      },
    } as unknown as Redis;
    await new UserJobLock(redis, new RedisKeyBuilder('movivo')).extend(USER_A, 'token');
    const [script, , key, token, ttl] = calls[0] ?? [];
    expect(script).toContain("redis.call('get', KEYS[1]) == ARGV[1]");
    expect([key, token, ttl]).toEqual([
      `movivo:u:${USER_A}:ai-response:lock`,
      'token',
      DEFAULT_LOCK_TTL_MS,
    ]);
  });
});
