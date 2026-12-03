import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { MAX_ACTIVE_FORBIDDEN_TOPICS } from '@movivo/shared';
import { desc } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { DRIZZLE } from '../database/database.constants';
import type { DrizzleClient } from '../database/database.module';
import { aiForbiddenTopics } from '../database/schema';
import { REDIS_CLIENT } from '../redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../redis/redis-key.util';
import { matchesTerm, normalizeForMatch } from './text-normalize';

export const FORBIDDEN_TOPICS_CACHE_TTL_MS = 60_000;
export const FORBIDDEN_TOPICS_CHANNEL_SEGMENTS = ['forbidden-topics', 'invalidate'] as const;

export interface ActiveForbiddenTopic {
  topicKey: string;
  label: string;
  phrases: string[];
  version: number;
}

export interface ForbiddenTopicHit {
  topicKey: string;
  label: string;
  version: number;
}

export class ForbiddenTopicsUnavailableError extends Error {
  constructor() {
    super('A configuração de temas proibidos está indisponível.');
    this.name = 'ForbiddenTopicsUnavailableError';
  }
}

@Injectable()
export class ForbiddenTopicsService implements OnModuleInit, OnModuleDestroy {
  private cached: { topics: ActiveForbiddenTopic[]; expiresAt: number } | null = null;
  private subscriber: Redis | null = null;

  constructor(
    @Inject(DRIZZLE) private readonly db: DrizzleClient,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ForbiddenTopicsService.name);
  }

  get channel(): string {
    return this.keys.global(...FORBIDDEN_TOPICS_CHANNEL_SEGMENTS);
  }

  onModuleInit(): void {
    try {
      this.subscriber = this.redis.duplicate();
      void this.subscriber.subscribe(this.channel);
      this.subscriber.on('message', () => this.invalidate());
      this.subscriber.on('error', (err: Error) =>
        this.logger.warn(
          { event: 'forbidden_topics_subscribe_error', err: err.message },
          'pub/sub de temas proibidos',
        ),
      );
    } catch (err) {
      this.subscriber = null;
      this.logger.warn(
        {
          event: 'forbidden_topics_subscribe_error',
          err: err instanceof Error ? err.message : err,
        },
        'sem pub/sub de temas proibidos — propagação cai no TTL de 60s',
      );
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.subscriber?.quit().catch(() => undefined);
  }

  invalidate(): void {
    this.cached = null;
  }

  async propagate(): Promise<void> {
    try {
      await this.redis.publish(this.channel, '1');
    } catch {}
    this.invalidate();
  }

  async evaluate(message: string): Promise<ForbiddenTopicHit | null> {
    const topics = await this.activeTopics();
    if (topics.length === 0) return null;
    const normalized = normalizeForMatch(message);
    for (const topic of topics) {
      if (topic.phrases.some((phrase) => matchesTerm(normalized, phrase))) {
        return { topicKey: topic.topicKey, label: topic.label, version: topic.version };
      }
    }
    return null;
  }

  async activeLabels(): Promise<string[]> {
    return (await this.activeTopics()).map((topic) => topic.label);
  }

  async activeTopics(): Promise<ActiveForbiddenTopic[]> {
    if (this.cached && this.cached.expiresAt > Date.now()) return this.cached.topics;
    let topics: ActiveForbiddenTopic[] = [];
    try {
      const rows = await this.db
        .select({
          topicKey: aiForbiddenTopics.topicKey,
          label: aiForbiddenTopics.label,
          phrases: aiForbiddenTopics.phrases,
          version: aiForbiddenTopics.version,
          status: aiForbiddenTopics.status,
        })
        .from(aiForbiddenTopics)
        .orderBy(desc(aiForbiddenTopics.version), desc(aiForbiddenTopics.createdAt));

      const seen = new Set<string>();
      for (const row of rows) {
        if (seen.has(row.topicKey)) continue;
        seen.add(row.topicKey);
        if (row.status === 'APPROVED') {
          topics.push({
            topicKey: row.topicKey,
            label: row.label,
            phrases: row.phrases,
            version: row.version,
          });
        }
      }
      topics = topics.slice(0, MAX_ACTIVE_FORBIDDEN_TOPICS);
    } catch (err) {
      this.logger.warn(
        { event: 'forbidden_topics_fallback', err: err instanceof Error ? err.message : err },
        'lista de temas proibidos indisponível',
      );
      if (this.cached) {
        this.cached.expiresAt = Date.now() + 10_000;
        return this.cached.topics;
      }
      throw new ForbiddenTopicsUnavailableError();
    }
    this.cached = { topics, expiresAt: Date.now() + FORBIDDEN_TOPICS_CACHE_TTL_MS };
    return topics;
  }
}
