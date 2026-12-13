import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { mealSlotSchema, type MealSlot } from '@movivo/shared';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import type { MealDelay } from '../nutrition/meal-timing';

const DELAY_TTL_SECONDS = 36 * 3_600;
const CLOCK = /^([01]\d|2[0-3]):[0-5]\d$/;

@Injectable()
export class MealTimingStore {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async postpone(userId: string, date: string, slot: MealSlot, at: string): Promise<void> {
    const key = this.key(userId, date);
    await this.redis.hset(key, slot, at);
    await this.redis.expire(key, DELAY_TTL_SECONDS);
  }

  async delaysOn(userId: string, date: string): Promise<MealDelay[]> {
    const stored = await this.redis.hgetall(this.key(userId, date));
    return Object.entries(stored).flatMap(([slot, at]) => {
      const parsed = mealSlotSchema.safeParse(slot);
      return parsed.success && CLOCK.test(at) ? [{ slot: parsed.data, at }] : [];
    });
  }

  private key(userId: string, date: string): string {
    return this.keys.forUser(userId, 'meal-timing', date);
  }
}
