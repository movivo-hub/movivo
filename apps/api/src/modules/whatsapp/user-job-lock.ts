import { Inject, Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';

export const DEFAULT_LOCK_TTL_MS = 60_000;

const RELEASE_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end`;

const EXTEND_SCRIPT = `if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('pexpire', KEYS[1], ARGV[2]) else return 0 end`;

@Injectable()
export class UserJobLock {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  private key(userId: string): string {
    return this.keys.forUser(userId, 'ai-response', 'lock');
  }

  async acquire(userId: string, ttlMs: number = DEFAULT_LOCK_TTL_MS): Promise<string | null> {
    const token = randomUUID();
    const ok = await this.redis.set(this.key(userId), token, 'PX', ttlMs, 'NX');
    return ok === 'OK' ? token : null;
  }

  async extend(userId: string, token: string, ttlMs: number = DEFAULT_LOCK_TTL_MS): Promise<void> {
    await this.redis.eval(EXTEND_SCRIPT, 1, this.key(userId), token, ttlMs);
  }

  async release(userId: string, token: string): Promise<void> {
    await this.redis.eval(RELEASE_SCRIPT, 1, this.key(userId), token);
  }
}
