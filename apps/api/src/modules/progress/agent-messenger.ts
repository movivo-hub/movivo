import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { ConversationStore } from '../conversation/conversation-store';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import {
  WHATSAPP_BUBBLE_SEPARATOR,
  type WhatsappOutboundJob,
} from '../jobs/whatsapp-outbound.contract';
import {
  hasOpenQuestion,
  isProactive,
  OPEN_QUESTION_WINDOW_MS,
  pace,
  PROACTIVE_WINDOW_MS,
} from './proactive-pacing';

@Injectable()
export class AgentMessenger {
  constructor(
    private readonly store: ConversationStore,
    private readonly queues: QueueManager,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(AgentMessenger.name);
  }

  send(
    userId: string,
    messages: readonly string[],
    dedupeId: string,
    now: Date = new Date(),
  ): Promise<void> {
    return this.deliver(userId, messages, dedupeId, now, true);
  }

  sendFixedText(
    userId: string,
    messages: readonly string[],
    dedupeId: string,
    now: Date = new Date(),
  ): Promise<void> {
    return this.deliver(userId, messages, dedupeId, now, false);
  }

  private async deliver(
    userId: string,
    messages: readonly string[],
    dedupeId: string,
    now: Date,
    audited: boolean,
  ): Promise<void> {
    const outgoing = isProactive(dedupeId)
      ? await this.paced(userId, messages, dedupeId, now, audited)
      : messages;
    if (!outgoing) return;
    const text = outgoing.join(WHATSAPP_BUBBLE_SEPARATOR);
    await this.store.persistTurn({
      userId,
      direction: 'OUTBOUND',
      content: text,
      validationPassed: true,
    });
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text,
      dedupeId,
      recorded: true,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', job, {
      jobId: `agent-message_${userId}_${dedupeId}`,
    });
    if (audited) await this.audit(userId, dedupeId, text);
  }

  private async paced(
    userId: string,
    messages: readonly string[],
    dedupeId: string,
    now: Date,
    audited: boolean,
  ): Promise<readonly string[] | null> {
    const key = this.keys.forUser(userId, 'proactive', 'sent');
    const since = now.getTime() - PROACTIVE_WINDOW_MS;
    const scored = await this.redis.zrangebyscore(key, since, '+inf', 'WITHSCORES');
    const recentSends = scored.filter((_, i) => i % 2 === 1).map(Number);
    const turns = await this.store.recentTurns(
      userId,
      new Date(now.getTime() - OPEN_QUESTION_WINDOW_MS),
    );
    const decision = pace(
      messages,
      {
        recentSends,
        openQuestion: hasOpenQuestion(turns, now),
        alreadySaid: turns.filter((turn) => turn.direction === 'OUTBOUND').map((turn) => turn.text),
      },
      now,
    );
    if (decision.verdict === 'DEFER') {
      const dueAt = now.getTime() + decision.delayMs;
      const job: FollowUpJob = {
        kind: 'DEFERRED_MESSAGE',
        userId,
        messages: [...messages],
        dedupeId,
        ...(audited ? {} : { fixedText: true }),
      };
      await this.queues.enqueue(QUEUE.studentFollowUp, 'deferred-message', job, {
        jobId: `deferred_${userId}_${dedupeId}_${dueAt}`.slice(0, 200),
        delay: decision.delayMs,
      });
      this.logger.info({ userId, dedupeId, event: 'proactive_deferred' }, 'mensagem adiada');
      return null;
    }
    if (decision.verdict === 'DROP') {
      this.logger.info(
        { userId, dedupeId, event: 'proactive_dropped' },
        'só repetia o que já foi dito',
      );
      return null;
    }
    await this.redis.zadd(key, now.getTime(), `${now.getTime()}:${dedupeId}`);
    await this.redis.zremrangebyscore(key, 0, since);
    await this.redis.expire(key, PROACTIVE_WINDOW_MS / 1_000);
    return decision.messages;
  }

  private async audit(userId: string, dedupeId: string, text: string): Promise<void> {
    try {
      const flow = dedupeId.split('_')[0]?.slice(0, 40) || 'agent';
      const review: FollowUpJob = { kind: 'QUALITY_REVIEW', userId, dedupeId, flow, text };
      await this.queues.enqueue(QUEUE.studentFollowUp, 'quality-review', review, {
        jobId: `quality-review_${userId}_${dedupeId}`.slice(0, 200),
      });
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'quality_enqueue_failed' }, 'auditoria não agendada');
    }
  }
}
