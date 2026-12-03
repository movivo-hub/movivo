import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import {
  type ConversionTouchpoint,
  trialEndedMessage,
  winbackMessage,
} from './subscription-messages';
import { TRIAL_DAYS, type SubscriptionPlan } from './subscription-model';
import { SubscriptionService } from './subscription.service';

const DAY_MS = 24 * 60 * 60 * 1000;

const TOUCHPOINTS: readonly { key: ConversionTouchpoint; dayOffset: number }[] = [
  { key: 'day7', dayOffset: 7 },
  { key: 'day10', dayOffset: 10 },
  { key: 'day13', dayOffset: 13 },
  { key: 'day14', dayOffset: 14 },
];

const GUARD_TTL_SECONDS = 60 * 24 * 3600;

export interface TrialStartJob {
  userId: string;
  plan?: SubscriptionPlan;
}
export interface TouchpointJob {
  userId: string;
  key: ConversionTouchpoint;
}
type ConversionJob = TrialStartJob | TouchpointJob;

@Injectable()
export class ConversionSequenceWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly subs: SubscriptionService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ConversionSequenceWorker.name);
  }

  onModuleInit(): void {
    this.workers.create<ConversionJob>(QUEUE.conversionSequence, (job) => this.process(job));
  }

  async process(job: Job<ConversionJob>): Promise<{ status: string }> {
    if (job.name === 'trial-start') {
      return this.handleTrialStart(job.data as TrialStartJob);
    }
    return this.handleTouchpoint(job.data as TouchpointJob);
  }

  private async handleTrialStart({ userId, plan }: TrialStartJob): Promise<{ status: string }> {
    const sub = await this.subs.startTrial(userId, plan ?? 'MONTHLY');
    for (const tp of TOUCHPOINTS) {
      const sendAt = sub.trialEndsAt
        ? sub.trialEndsAt.getTime() + (tp.dayOffset - TRIAL_DAYS) * DAY_MS
        : Date.now() + tp.dayOffset * DAY_MS;
      await this.queues.enqueue(
        QUEUE.conversionSequence,
        'touchpoint',
        { userId, key: tp.key },
        { jobId: `conv_${userId}_${tp.key}`, delay: Math.max(0, sendAt - Date.now()) },
      );
    }
    return { status: 'SCHEDULED' };
  }

  private async handleTouchpoint({ userId, key }: TouchpointJob): Promise<{ status: string }> {
    let sub = await this.subs.getForUser(userId);
    if (!sub) return { status: 'NO_SUBSCRIPTION' };

    if (sub.status === 'ACTIVE' || sub.status === 'CANCELED' || sub.status === 'PAUSED') {
      this.logger.info(
        { userId, touchpoint: key, status: sub.status },
        'sequência de conversão interrompida (fora do trial)',
      );
      return { status: `SKIP_${sub.status}` };
    }

    const expiration = await this.subs.expireTrial(userId);
    if (expiration.status === 'TRIAL_NOT_ENDED') return expiration;
    if (expiration.status.startsWith('SKIP_')) return expiration;
    sub = await this.subs.getForUser(userId);
    if (!sub || sub.status !== 'EXPIRED') return { status: `SKIP_${sub?.status ?? 'NONE'}` };

    const guard = this.keys.forUser(userId, 'conv-sent', key);
    if (await this.redis.get(guard)) return { status: 'ALREADY_SENT' };

    await this.sendMessage(userId, key);
    await this.redis.set(guard, '1', 'EX', GUARD_TTL_SECONDS, 'NX');
    this.logger.info(
      { event: 'conversion_message_sent', userId, touchpoint: key },
      'conversion_message_sent',
    );
    if (key === 'winback') this.logger.info({ event: 'winback_sent', userId }, 'winback_sent');
    return { status: 'SENT' };
  }

  private async sendMessage(userId: string, key: ConversionTouchpoint): Promise<void> {
    const text = await this.messageFor(userId, key);
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'agent-message',
      {
        userId,
        type: 'CONVERSATION_MESSAGE',
        text,
        dedupeId: `conv_${key}`,
      },
      { jobId: `conv-msg_${userId}_${key}` },
    );
  }

  private async messageFor(userId: string, key: ConversionTouchpoint): Promise<string> {
    if (key === 'winback') return winbackMessage(await this.subs.createCheckoutLink(userId));
    return trialEndedMessage(
      await this.subs.firstNameFor(userId),
      await this.subs.createShortCheckoutLink(userId),
      await this.subs.createShortCancelLink(userId),
    );
  }
}
