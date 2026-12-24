import { createHash } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../redis';
import type { ToolLedger } from './tool-gate';

const NAMESPACE = 'agent-tools';

function digest(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

@Injectable()
export class RedisToolLedger {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  forStudent(userId: string): ToolLedger {
    const keyOf = (kind: string, key: string) =>
      this.keys.forUser(userId, NAMESPACE, kind, digest(key));
    return {
      claim: async (key, ttlSeconds) =>
        (await this.redis.set(keyOf('claim', key), '1', 'EX', ttlSeconds, 'NX')) !== null,
      release: async (key) => {
        await this.redis.del(keyOf('claim', key));
      },
      spend: async (key, limit, windowSeconds) => {
        const counter = keyOf('spend', key);
        const replies = await this.redis
          .multi()
          .set(counter, 0, 'EX', windowSeconds, 'NX')
          .incr(counter)
          .exec();
        const [failure, used] = replies?.[1] ?? [new Error('cota sem resposta do Redis'), null];
        if (failure) throw failure;
        return Number(used) <= limit;
      },
    };
  }
}
