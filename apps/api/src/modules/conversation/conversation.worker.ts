import { randomUUID } from 'node:crypto';

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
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
import type { AiResponseJob } from '../whatsapp/student-message-queue';
import { UserJobLock } from '../whatsapp/user-job-lock';
import { ConversationStore } from './conversation-store';
import { isOnlyAcknowledgements, withoutAcknowledgements } from './inbound-acknowledgement';
import { chatReplySource, FALLBACK_MESSAGE } from './messages';
import { PhotoConsentRevocationService } from './photo-consent-revocation.service';
import { ConversationOrchestrator } from './orchestrator.service';
import { TYPING_KEEP_ALIVE_MS, whileTyping } from './typing-keep-alive';

const MAX_MESSAGE_CHARS = 4000;
const PENDING_RETRIGGER_MS = 5_000;
const NOTICE_AFTER_ATTEMPTS = 2;
const NOTICE_TTL_SECONDS = 3_600;

interface WaitingMessage {
  text: string;
  ts?: number;
  messageId?: string;
  replyTo?: string;
  turnId?: string;
}

type Waiting = ReadonlyArray<{ index: number; message: WaitingMessage }>;

function waitingOf(lines: readonly string[]): Waiting {
  return lines.flatMap((line, index) => {
    try {
      const message = JSON.parse(line) as WaitingMessage;
      return message.text ? [{ index, message }] : [];
    } catch {
      return [];
    }
  });
}

function joined(texts: readonly string[]): string {
  return texts.join(' ').slice(0, MAX_MESSAGE_CHARS);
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
    private readonly flags: BehaviorFlagsReader,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ConversationWorker.name);
  }

  onModuleInit(): void {
    const worker = this.workers.create<AiResponseJob>(QUEUE.aiResponse, (job) => this.process(job));
    worker.on('failed', (job, err) => {
      if (!job) return;
      void this.afterFailure(job, err).catch((e: unknown) =>
        this.logger.error({ jobId: job.id, err: e }, 'aviso de resposta atrasada falhou'),
      );
    });
  }

  async process(job: Job<AiResponseJob>): Promise<{ status: string }> {
    const { userId } = job.data;
    const batchKey = this.batchKey(userId);

    const token = await this.lock.acquire(userId);
    if (!token) {
      await this.requeuePending(userId);
      return { status: 'LOCKED' };
    }

    let status: string;
    try {
      const lines = await this.redis.lrange(batchKey, 0, -1);
      status = await this.answer(job.data, waitingOf(lines), token);
      await this.redis.ltrim(batchKey, lines.length, -1);
    } finally {
      await this.lock.release(userId, token);
    }
    await this.requeuePending(userId);
    return { status };
  }

  private async answer(
    { userId, correlationId }: AiResponseJob,
    waiting: Waiting,
    token: string,
  ): Promise<string> {
    if (!(await this.consent.hasActiveForUser(userId))) {
      this.logger.info(
        { event: 'conversation_discarded_no_consent', userId },
        'lote descartado: sem consentimento',
      );
      return 'CONSENT_REVOKED';
    }
    if (waiting.length === 0) return 'EMPTY';
    await this.markResponded(userId);
    const messages = waiting.map(({ message }) => message);
    const texts = messages.map(({ text }) => text);

    if (await this.attendance.isPaused(userId)) {
      await this.saveInbound(userId, waiting, joined);
      return 'PAUSED';
    }
    if (isOnlyAcknowledgements(texts)) {
      await this.saveInbound(userId, waiting, joined);
      return 'ACK_SILENT';
    }
    const withoutThanks = (said: readonly string[]) => joined(withoutAcknowledgements(said));
    const message = withoutThanks(texts);
    const inboundId = await this.saveInbound(userId, waiting, withoutThanks);

    const privacyReply = await this.photoConsent.handle(userId, message);
    if (privacyReply) {
      await this.reply(userId, correlationId, privacyReply);
      return 'PHOTO_CONSENT_FLOW';
    }

    await this.scheduleMemoryCuration(userId);
    await this.typing(userId);

    const handle = () =>
      this.orchestrator.handle({
        userId,
        text: message,
        messageIds: messages.flatMap(({ messageId }) => (messageId ? [messageId] : [])),
        replyTo: messages.findLast(({ replyTo }) => replyTo)?.replyTo,
        correlationId,
        receivedAt: Math.min(...messages.map(({ ts }) => ts ?? Date.now())),
      });
    const result =
      (await this.flags.current()).conversationQuality === 'v2'
        ? await whileTyping(handle, () => this.keepAlive(userId, token))
        : await handle();
    if (result.reply) {
      const source = result.source ?? chatReplySource(result.reply);
      await this.reply(userId, correlationId, result.reply, source);
    }
    if (result.guarded && inboundId) await this.markGuarded(userId, inboundId);
    return result.status;
  }

  private batchKey(userId: string): string {
    return this.keys.forUser(userId, 'ai-response', 'batch');
  }

  private async saveInbound(
    userId: string,
    waiting: Waiting,
    contentOf: (texts: readonly string[]) => string,
  ): Promise<string | null> {
    const unsaved = waiting.filter(({ message }) => !message.turnId);
    if (unsaved.length === 0) return waiting.at(-1)?.message.turnId ?? null;
    const turnId = await this.store.persistTurn({
      userId,
      direction: 'INBOUND',
      content: contentOf(unsaved.map(({ message }) => message.text)),
    });
    if (!turnId) return null;
    const saved = this.redis.multi();
    for (const { index, message } of unsaved) {
      saved.lset(this.batchKey(userId), index, JSON.stringify({ ...message, turnId }));
    }
    await saved.exec();
    return turnId;
  }

  private async reply(
    userId: string,
    correlationId: string,
    text: string,
    sourceType?: string,
  ): Promise<void> {
    const recorded = await this.store
      .persistTurn({
        userId,
        direction: 'OUTBOUND',
        content: text,
        validationPassed: true,
        ...(sourceType ? { sourceType } : {}),
      })
      .then(
        () => true,
        (err: unknown) => {
          this.logger.warn(
            { userId, err, event: 'reply_not_recorded' },
            'resposta fora do histórico: o envio grava',
          );
          return false;
        },
      );
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text,
      dedupeId: correlationId,
      recorded,
      ...(sourceType ? { sourceType } : {}),
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', job, {
      jobId: `agent-message_${correlationId}`,
    });
  }

  private async keepAlive(userId: string, token: string): Promise<void> {
    await Promise.all([this.lock.extend(userId, token), this.typing(userId, TYPING_KEEP_ALIVE_MS)]);
  }

  private async typing(userId: string, typingMs?: number): Promise<void> {
    const job: WhatsappOutboundJob = { userId, type: 'TYPING', ...(typingMs ? { typingMs } : {}) };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-typing', job, { attempts: 1 });
  }

  private async markGuarded(userId: string, turnId: string): Promise<void> {
    try {
      await this.store.markGuarded(userId, turnId);
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'guarded_turn_not_marked' }, 'turno não marcado');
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

  private async requeuePending(userId: string): Promise<void> {
    try {
      const batchKey = this.batchKey(userId);
      if ((await this.redis.llen(batchKey)) === 0) return;
      const followUp: AiResponseJob = {
        userId,
        batchKey,
        correlationId: randomUUID(),
        enqueuedAt: Date.now(),
      };
      await this.queues.enqueue(QUEUE.aiResponse, 'agent-response', followUp, {
        delay: PENDING_RETRIGGER_MS,
      });
    } catch (err: unknown) {
      this.logger.warn(
        { userId, err, event: 'conversation_orphan_requeue_failed' },
        'não foi possível reenfileirar o lote',
      );
    }
  }

  private async afterFailure(job: Job<AiResponseJob>, err: Error): Promise<void> {
    if (job.attemptsMade === NOTICE_AFTER_ATTEMPTS) await this.askToWait(job.data);
    if (isFinalFailure(job)) await this.handOver(job, err);
  }

  private async askToWait({ userId, correlationId }: AiResponseJob): Promise<void> {
    const key = this.keys.forUser(userId, 'ai-response', 'waiting-notice');
    if ((await this.redis.set(key, '1', 'EX', NOTICE_TTL_SECONDS, 'NX')) !== 'OK') return;
    const notice: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text: FALLBACK_MESSAGE,
      dedupeId: `wait_${correlationId}`,
      sourceType: chatReplySource(FALLBACK_MESSAGE),
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', notice, {
      jobId: `agent-message_wait_${correlationId}`,
    });
  }

  private async handOver(job: Job<AiResponseJob>, err: Error): Promise<void> {
    const { userId } = job.data;
    this.logger.error(
      { userId, jobId: job.id, err: err.message, event: 'conversation_dlq' },
      'resposta esgotou os retries',
    );
    const token = await this.lock.acquire(userId);
    if (!token) return;
    try {
      const lines = await this.redis.lrange(this.batchKey(userId), 0, -1);
      const tried = waitingOf(lines).findLast(({ message }) => message.turnId);
      if (!tried) return;
      await this.orchestrator.leftWithoutAnswer(userId);
      await this.redis.ltrim(this.batchKey(userId), tried.index + 1, -1);
    } finally {
      await this.lock.release(userId, token);
    }
  }
}
