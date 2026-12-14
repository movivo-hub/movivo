import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { mealSlotSchema, type MealSlot } from '@movivo/shared';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';

export const MEAL_QUESTION_TTL_SECONDS = 3 * 3_600;

export interface MealQuestion {
  logId: string;
  choices: MealSlot[];
}

function parse(raw: string): MealQuestion | null {
  try {
    const value = JSON.parse(raw) as { logId?: unknown; choices?: unknown };
    const choices = mealSlotSchema.array().safeParse(value.choices);
    return typeof value.logId === 'string' && choices.success
      ? { logId: value.logId, choices: choices.data }
      : null;
  } catch {
    return null;
  }
}

@Injectable()
export class MealQuestionStore {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
  ) {}

  async open(userId: string): Promise<MealQuestion[]> {
    const raw = await this.redis.lrange(this.key(userId), 0, -1);
    return raw.flatMap((entry) => parse(entry) ?? []);
  }

  async push(userId: string, question: MealQuestion): Promise<number> {
    const key = this.key(userId);
    const size = await this.redis.rpush(key, JSON.stringify(question));
    await this.redis.expire(key, MEAL_QUESTION_TTL_SECONDS);
    return size;
  }

  async take(userId: string, logId: string): Promise<MealQuestion | null> {
    const key = this.key(userId);
    for (const raw of await this.redis.lrange(key, 0, -1)) {
      const question = parse(raw);
      if (question?.logId === logId && (await this.redis.lrem(key, 1, raw)) > 0) return question;
    }
    return null;
  }

  private key(userId: string): string {
    return this.keys.forUser(userId, 'meal-log', 'questions');
  }
}
