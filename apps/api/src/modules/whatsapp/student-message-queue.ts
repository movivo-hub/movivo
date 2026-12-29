import { randomUUID } from 'node:crypto';

import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';

const DEBOUNCE_MS = 15_000;
const BATCH_TTL_SECONDS = 86_400;

export interface AiResponseJob {
  readonly userId: string;
  readonly batchKey: string;
  readonly correlationId: string;
  readonly enqueuedAt: number;
}

export interface StudentMessage {
  text: string;
  ts: number;
  messageId: string;
  replyTo?: string;
}

@Injectable()
export class StudentMessageQueue {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly queues: QueueManager,
  ) {}

  async push(
    userId: string,
    message: StudentMessage,
    correlationId: string = randomUUID(),
  ): Promise<'ENQUEUED' | 'JOINED'> {
    const batchKey = this.keys.forUser(userId, 'ai-response', 'batch');
    await this.redis.rpush(batchKey, JSON.stringify(message));
    await this.redis.expire(batchKey, BATCH_TTL_SECONDS);

    const debounceKey = this.keys.forUser(userId, 'ai-response', 'debounce');
    const opened = await this.redis.set(debounceKey, '1', 'EX', DEBOUNCE_MS / 1_000, 'NX');
    if (opened !== 'OK') return 'JOINED';

    const job: AiResponseJob = { userId, batchKey, correlationId, enqueuedAt: message.ts };
    await this.queues.enqueue(QUEUE.aiResponse, 'agent-response', job, { delay: DEBOUNCE_MS });
    return 'ENQUEUED';
  }
}
