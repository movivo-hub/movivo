import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { AttendanceService } from '../../core/database/attendance.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { isFinalFailure } from '../jobs/dlq.handler';
import { MEMORY_CURATE_WINDOW_MS, type FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { OutreachService } from '../student-state/outreach.service';
import { UserJobLock } from '../whatsapp/user-job-lock';
import type { AiResponseJob } from '../whatsapp/whatsapp-inbound.service';
import { ConversationStore } from './conversation-store';
import { isOnlyAcknowledgements, withoutAcknowledgements } from './inbound-acknowledgement';
import { FALLBACK_MESSAGE } from './messages';
import { PhotoConsentRevocationService } from './photo-consent-revocation.service';
import { ConversationOrchestrator } from './orchestrator.service';

const MAX_MESSAGE_CHARS = 4000;
const ORPHAN_BATCH_RETRIGGER_MS = 5_000;

interface BatchEntry {
  text: string;
  messageId?: string;
  replyTo?: string;
}

@Injectable()
export class ConversationWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly lock: UserJobLock,
    private readonly consent: HealthConsentService,
    private readonly attendance: AttendanceService,
    private readonly store: ConversationStore,
    private readonly orchestrator: ConversationOrchestrator,
    private readonly photoConsent: PhotoConsentRevocationService,
    private readonly outreach: OutreachService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ConversationWorker.name);
  }

  onModuleInit(): void {
    const worker = this.workers.create<AiResponseJob>(QUEUE.aiResponse, (job) => this.process(job));
    worker.on('failed', (job, err) => {
      if (job && isFinalFailure(job)) {
        void this.handleTerminalFailure(job as Job<AiResponseJob>, err).catch((e: unknown) =>
          this.logger.error({ jobId: job.id, err: e }, 'fallback de DLQ da resposta falhou'),
        );
      }
    });
  }

  async process(job: Job<AiResponseJob>): Promise<{ status: string }> {
    const { userId, correlationId } = job.data;
    const batchKey = this.keys.forUser(userId, 'ai-response', 'batch');

    const token = await this.lock.acquire(userId);
    if (!token) return { status: 'LOCKED' };

    try {
      const entries = await this.drain(batchKey);
      if (!(await this.consent.hasActiveForUser(userId))) {
        this.logger.info(
          { event: 'conversation_discarded_no_consent', userId },
          'lote descartado: sem consentimento',
        );
        return { status: 'CONSENT_REVOKED' };
      }
      const texts = entries.map((e) => e.text);
      const raw = texts.join(' ').slice(0, MAX_MESSAGE_CHARS);
      if (raw) await this.markResponded(userId);

      if (await this.attendance.isPaused(userId)) {
        if (raw) await this.store.persistTurn({ userId, direction: 'INBOUND', content: raw });
        return { status: 'PAUSED' };
      }

      if (!raw) {
        if (job.attemptsMade > 0)
          await this.deliver(userId, `${correlationId}_retry`, FALLBACK_MESSAGE);
        return { status: 'EMPTY' };
      }

      if (isOnlyAcknowledgements(texts)) {
        await this.store.persistTurn({ userId, direction: 'INBOUND', content: raw });
        return { status: 'ACK_SILENT' };
      }
      const kept = withoutAcknowledgements(texts);
      const message = kept.join(' ').slice(0, MAX_MESSAGE_CHARS);

      await this.store.persistTurn({ userId, direction: 'INBOUND', content: message });

      const privacyReply = await this.photoConsent.handle(userId, message);
      if (privacyReply) {
        await this.store.persistTurn({
          userId,
          direction: 'OUTBOUND',
          content: privacyReply,
          validationPassed: true,
        });
        await this.deliver(userId, correlationId, privacyReply);
        return { status: 'PHOTO_CONSENT_FLOW' };
      }

      await this.scheduleMemoryCuration(userId);
      await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-typing', {
        userId,
        type: 'TYPING',
      } satisfies WhatsappOutboundJob);

      const result = await this.orchestrator.handle({
        userId,
        text: message,
        messageIds: entries.flatMap((e) => (e.messageId ? [e.messageId] : [])),
        replyTo: entries.findLast((e) => e.replyTo)?.replyTo,
        correlationId,
      });
      if (result.reply) {
        await this.store.persistTurn({
          userId,
          direction: 'OUTBOUND',
          content: result.reply,
          validationPassed: true,
        });
        await this.deliver(userId, correlationId, result.reply);
      }
      return { status: result.status };
    } finally {
      await this.lock.release(userId, token);
      await this.requeueOrphanedBatch(userId, batchKey, correlationId);
    }
  }

  private async markResponded(userId: string): Promise<void> {
    try {
      await this.outreach.markResponded(userId);
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'outreach_response_failed' }, 'resposta não anotada');
    }
  }

  private async scheduleMemoryCuration(userId: string): Promise<void> {
    try {
      const bucket = Math.floor(Date.now() / MEMORY_CURATE_WINDOW_MS);
      const job: FollowUpJob = { kind: 'MEMORY_CURATE', userId };
      await this.queues.enqueue(QUEUE.studentFollowUp, 'memory-curate', job, {
        jobId: `memory-curate_${userId}_${bucket}`,
        delay: MEMORY_CURATE_WINDOW_MS,
      });
    } catch (err: unknown) {
      this.logger.warn(
        { userId, err, event: 'memory_curate_enqueue_failed' },
        'memória não agendada',
      );
    }
  }

  private async deliver(userId: string, correlationId: string, text: string): Promise<void> {
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text,
      dedupeId: correlationId,
      recorded: true,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', job, {
      jobId: `agent-message_${correlationId}`,
    });
  }

  private async drain(batchKey: string): Promise<BatchEntry[]> {
    const result = await this.redis.multi().lrange(batchKey, 0, -1).del(batchKey).exec();
    const items = (result?.[0]?.[1] ?? []) as string[];
    return items.flatMap((raw) => {
      try {
        const parsed = JSON.parse(raw) as BatchEntry;
        return parsed.text
          ? [{ text: parsed.text, messageId: parsed.messageId, replyTo: parsed.replyTo }]
          : [];
      } catch {
        return [];
      }
    });
  }

  private async requeueOrphanedBatch(
    userId: string,
    batchKey: string,
    correlationId: string,
  ): Promise<void> {
    try {
      if ((await this.redis.llen(batchKey)) === 0) return;
      const followUp: AiResponseJob = { userId, batchKey, correlationId, enqueuedAt: Date.now() };
      await this.queues.enqueue(QUEUE.aiResponse, 'agent-response', followUp, {
        delay: ORPHAN_BATCH_RETRIGGER_MS,
      });
    } catch (err: unknown) {
      this.logger.warn(
        { userId, err, event: 'conversation_orphan_requeue_failed' },
        'não foi possível reenfileirar o lote',
      );
    }
  }

  private async handleTerminalFailure(job: Job<AiResponseJob>, err: Error): Promise<void> {
    const { userId, correlationId } = job.data;
    this.logger.error(
      { userId, jobId: job.id, err: err.message, event: 'conversation_dlq' },
      'resposta esgotou os retries',
    );
    const fallback: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text: FALLBACK_MESSAGE,
      dedupeId: `dlq_${correlationId}`,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', fallback, {
      jobId: `agent-message_dlq_${correlationId}`,
    });
  }
}
