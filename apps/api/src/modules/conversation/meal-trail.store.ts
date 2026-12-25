import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';

const TTL_SECONDS = {
  last: 2 * 3_600,
  'just-logged': 45 * 60,
  'photo-check': 6 * 3_600,
  query: 30 * 60,
} as const;

export type MealTrail = keyof typeof TTL_SECONDS;

@Injectable()
export class MealTrailStore {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  read(userId: string, trail: MealTrail): Promise<string | null> {
    return this.redis.get(this.key(userId, trail));
  }

  async mark(userId: string, trail: MealTrail, value: string): Promise<void> {
    await this.redis.set(this.key(userId, trail), value, 'EX', TTL_SECONDS[trail]);
  }

  async clear(userId: string, trail: MealTrail): Promise<void> {
    await this.redis.del(this.key(userId, trail));
  }

  private key(userId: string, trail: MealTrail): string {
    return this.keys.forUser(userId, 'meal-log', trail);
  }
}
