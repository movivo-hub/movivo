import { Redis } from 'ioredis';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { AppConfigService, getAppConfig } from '../src/core/config';
import { buildRedisOptions } from '../src/core/redis/redis.module';
import { RedisKeyBuilder } from '../src/core/redis/redis-key.util';

const RUN = Date.now().toString().slice(-8);
const USER_A = '3f1b2c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d';
const USER_B = 'a1b2c3d4-e5f6-4718-9a0b-1c2d3e4f5061';
const SEGMENT = `it-${RUN}`;

const config = new AppConfigService(getAppConfig());
const redis = new Redis(buildRedisOptions(config));
const keys = new RedisKeyBuilder(config.redis.keyPrefix);

beforeAll(async () => {
  await redis.ping();
}, 60_000);

afterAll(async () => {
  const mine = await redis.keys(`*:${SEGMENT}`);
  if (mine.length > 0) await redis.del(...mine);
  await redis.quit();
});

describe('Redis — namespacing por user_id isola titulares (TASK-1.8.2c)', () => {
  it('o valor de A não é legível pelo namespace de B', async () => {
    const keyA = keys.forUser(USER_A, SEGMENT);
    const keyB = keys.forUser(USER_B, SEGMENT);
    expect(keyA).not.toBe(keyB);

    await redis.set(keyA, 'segredo-de-A');

    expect(await redis.get(keyB)).toBeNull();
    expect(await redis.get(keyA)).toBe('segredo-de-A');
  });

  it('o SCAN do padrão de A traz a chave de A e NUNCA a de B', async () => {
    const keyA = keys.forUser(USER_A, SEGMENT);
    const keyB = keys.forUser(USER_B, SEGMENT);
    await redis.set(keyA, '1');
    await redis.set(keyB, '1');

    const found = await scanAll(redis, keys.userScanPattern(USER_A));
    expect(found).toContain(keyA);
    expect(found).not.toContain(keyB);
  });
});

async function scanAll(client: Redis, pattern: string): Promise<string[]> {
  const out: string[] = [];
  let cursor = '0';
  do {
    const [next, batch] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
    out.push(...batch);
    cursor = next;
  } while (cursor !== '0');
  return out;
}
