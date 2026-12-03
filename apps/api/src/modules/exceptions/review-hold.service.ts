import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';

import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';

export const REVIEW_HOLD_TTL_SECONDS = 120;
export const REVIEW_RECHECK_MS = 15_000;
const DEFERRED_TTL_SECONDS = 24 * 60 * 60;

export interface ProtocolAutoReleaseJob {
  userId: string;
  exceptionCaseId: string;
}

@Injectable()
export class ReviewHoldService {
  constructor(
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly queues: QueueManager,
  ) {}

  private key(name: string, { userId, exceptionCaseId }: ProtocolAutoReleaseJob): string {
    return this.keys.forUser(userId, name, 'case', exceptionCaseId);
  }

  async hold(target: ProtocolAutoReleaseJob): Promise<void> {
    await this.redis.set(this.key('review-hold', target), '1', 'EX', REVIEW_HOLD_TTL_SECONDS);
  }

  async isHeld(target: ProtocolAutoReleaseJob): Promise<boolean> {
    return (await this.redis.exists(this.key('review-hold', target))) === 1;
  }

  async deferRelease(target: ProtocolAutoReleaseJob): Promise<void> {
    await this.redis.set(this.key('release-deferred', target), '1', 'EX', DEFERRED_TTL_SECONDS);
    const first = await this.redis.set(
      this.key('release-recheck', target),
      '1',
      'PX',
      REVIEW_RECHECK_MS,
      'NX',
    );
    if (first !== 'OK') return;
    await this.queues.enqueue(QUEUE.protocolAutoRelease, 'auto-release', target, {
      delay: REVIEW_RECHECK_MS,
      jobId: `auto-release_${target.exceptionCaseId}_hold_${Date.now()}`,
    });
  }

  async release(target: ProtocolAutoReleaseJob): Promise<boolean> {
    await this.redis.del(this.key('review-hold', target));
    const deferred = await this.redis.getdel(this.key('release-deferred', target));
    if (deferred === null) return false;
    await this.queues.enqueue(QUEUE.protocolAutoRelease, 'auto-release', target, {
      jobId: `auto-release_${target.exceptionCaseId}_leave_${Date.now()}`,
    });
    return true;
  }
}
