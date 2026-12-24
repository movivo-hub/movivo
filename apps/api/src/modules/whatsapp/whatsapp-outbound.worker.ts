import { createHash } from 'node:crypto';

import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { type Job } from 'bullmq';
import { and, eq, inArray, isNull, or } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../../core/config';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { conversations, staff, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { ConversationEventsService } from '../../core/event-bus/conversation-events.service';
import { REDIS_CLIENT } from '../../core/redis/redis.constants';
import { REDIS_KEY_BUILDER, RedisKeyBuilder } from '../../core/redis/redis-key.util';
import { QUEUE } from '../jobs/jobs.config';
import { PlanDocumentRegistry } from '../jobs/plan-document.registry';
import type { WhatsappJobType, WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { WorkerFactory } from '../jobs/worker.factory';
import { FEEDBACK_BUTTONS } from './feedback';
import {
  BUBBLE_SEPARATOR,
  confirmationCareMessage,
  confirmationMessage,
  PHONE_VERIFICATION_TEMPLATE,
} from './message-templates';
import { WHATSAPP_TRANSPORT, type WhatsappTransport } from './whatsapp-transport';
import { withoutEmDash } from '../../core/text/punctuation';

export type { WhatsappOutboundJob };

const SENT_MARKER_TTL_SECONDS = 7 * 24 * 3600;

export function markerSegment(dedupeId: string): string {
  return /^[A-Za-z0-9._-]{1,40}$/.test(dedupeId)
    ? dedupeId
    : `h.${createHash('sha256').update(dedupeId).digest('hex').slice(0, 32)}`;
}
const HEALTH_JOB_TYPES: ReadonlySet<WhatsappJobType> = new Set([
  'CONFIRMATION_CARE',
  'CONVERSATION_MESSAGE',
  'CHECKIN_MESSAGE',
  'TRAINING_LINK',
  'MANUAL_MESSAGE',
]);

@Injectable()
export class WhatsappOutboundWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly db: TenantDatabase,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    @Inject(WHATSAPP_TRANSPORT) private readonly transport: WhatsappTransport,
    private readonly healthConsent: HealthConsentService,
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
    private readonly cipher: HealthCipherService,
    private readonly conversationEvents: ConversationEventsService,
    private readonly planDocuments: PlanDocumentRegistry,
  ) {
    this.logger.setContext(WhatsappOutboundWorker.name);
  }

  onModuleInit(): void {
    this.workers.create<WhatsappOutboundJob>(QUEUE.whatsappOutbound, (job) => this.process(job));
  }

  async process(job: Job<WhatsappOutboundJob>): Promise<{ status: string }> {
    const { userId, type, dedupeId, typingMs } = job.data;

    if (type === 'PHONE_VERIFICATION') {
      const { phoneNumber, code } = job.data;
      if (!phoneNumber || !code) {
        this.logger.warn({ type }, 'PHONE_VERIFICATION sem destino ou código — descartado');
        return { status: 'INVALID' };
      }
      await this.transport.sendTemplate(phoneNumber, PHONE_VERIFICATION_TEMPLATE, [code]);
      return { status: 'SENT' };
    }

    if (type === 'STAFF_QUEUE_ALERT') return this.sendStaffQueueAlert(job.data);

    if (!userId) {
      this.logger.warn({ type }, 'job de outbound sem titular — descartado');
      return { status: 'INVALID' };
    }

    if (HEALTH_JOB_TYPES.has(type) && !(await this.healthConsent.hasActiveForUser(userId))) {
      this.logger.info(
        { event: 'whatsapp_outbound_discarded_no_consent', userId, type },
        'outbound de saúde descartado após revogação',
      );
      return { status: 'CONSENT_REVOKED' };
    }

    const phone = await this.resolvePhone(userId);
    if (!phone) {
      this.logger.warn({ userId }, 'usuário sem telefone — nada a enviar');
      return { status: 'NO_PHONE' };
    }

    if (type === 'TYPING') {
      await this.transport.sendTyping?.(phone, typingMs);
      return { status: 'TYPING' };
    }

    const marker = markerSegment(String(dedupeId ?? '') || 'na');
    const markerKey = this.keys.forUser(userId, 'wa-sent', type, marker);
    const partKey = (part: string) =>
      this.keys.forUser(userId, 'wa-sent', type, `${marker}.${part}`);

    if ((await this.redis.exists(markerKey)) === 1) {
      this.logger.info({ userId, type }, 'mensagem já enviada — job idempotente, nada a fazer');
      return { status: 'ALREADY_SENT' };
    }

    const built = await this.buildText(job.data);
    if (!built) return { status: 'SKIPPED' };
    const text = withoutEmDash(built);
    const alreadyRecorded = type === 'MANUAL_MESSAGE' || job.data.recorded === true;
    await this.sendBubbles(text, phone, job.data, alreadyRecorded ? undefined : userId, partKey);
    for (const [index, document] of (job.data.documents ?? []).entries()) {
      const key = partKey(`d${index}`);
      if ((await this.redis.exists(key)) === 1) continue;
      if (document.plan) {
        const pdf = await this.planDocuments.render(userId, document.plan);
        if (!pdf) {
          this.logger.warn(
            { userId, plan: document.plan },
            'protocolo sem versão ativa — PDF não enviado',
          );
          continue;
        }
        await this.transport.sendDocumentFile?.(
          phone,
          pdf.buffer.toString('base64'),
          withoutEmDash(document.caption),
          pdf.fileName,
        );
      } else if (document.url) {
        await this.transport.sendDocument?.(
          phone,
          document.url,
          withoutEmDash(document.caption),
          document.fileName,
        );
      }
      await this.redis.set(key, '1', 'EX', SENT_MARKER_TTL_SECONDS);
      await this.recordOutbound(userId, `[PDF] ${withoutEmDash(document.caption)}`, type);
    }
    if (job.data.closingText?.trim()) {
      await this.sendBubbles(
        withoutEmDash(job.data.closingText),
        phone,
        { type },
        alreadyRecorded ? undefined : userId,
        (part) => partKey(`c${part}`),
      );
    }
    await this.redis.set(markerKey, '1', 'EX', SENT_MARKER_TTL_SECONDS);
    return { status: 'SENT' };
  }

  private async sendBubbles(
    text: string,
    phone: string,
    data: Pick<WhatsappOutboundJob, 'buttons' | 'feedback' | 'type' | 'sourceType'>,
    recordForUserId?: string,
    partKey?: (part: string) => string,
  ): Promise<void> {
    const bubbles = text.split(BUBBLE_SEPARATOR).filter((b) => b.trim());
    for (const [i, bubble] of bubbles.entries()) {
      const key = partKey?.(`b${i}`);
      if (key && (await this.redis.exists(key)) === 1) continue;
      const isLast = i === bubbles.length - 1;
      const buttons = isLast
        ? (data.buttons ?? (data.feedback ? FEEDBACK_BUTTONS : undefined))
        : undefined;
      await this.transport.send({ to: phone, text: bubble, buttons });
      if (key) await this.redis.set(key, '1', 'EX', SENT_MARKER_TTL_SECONDS);
      if (recordForUserId)
        await this.recordOutbound(recordForUserId, bubble, data.sourceType ?? data.type);
    }
  }

  private async recordOutbound(userId: string, text: string, sourceType?: string): Promise<void> {
    try {
      const content = await this.cipher.encryptText(text);
      await this.db.runAsUser(userId, 'USER', async (tx) => {
        await tx.insert(conversations).values({
          userId,
          direction: 'OUTBOUND',
          origin: 'SYSTEM',
          sourceType: sourceType ?? null,
          content,
        });
      });
      this.conversationEvents.emitMessage(userId, 'OUTBOUND');
    } catch (err: unknown) {
      this.logger.warn(
        { err, userId, event: 'whatsapp_outbound_history_failed' },
        'mensagem enviada, mas não foi gravada no histórico de conversas',
      );
    }
  }

  private async staffAlertRecipients(): Promise<string[]> {
    const phones = new Set<string>();
    const configured = this.config.whatsapp.staffQueueAlertPhone;
    if (configured) phones.add(configured);
    try {
      const rows = await this.db.runAsSystem((tx) =>
        tx
          .select({ phone: staff.phoneNumber })
          .from(staff)
          .where(
            and(
              eq(staff.status, 'ACTIVE'),
              or(
                eq(staff.role, 'ADMIN'),
                and(eq(staff.role, 'PROFESSIONAL'), eq(staff.councilActive, true)),
              ),
            ),
          ),
      );
      for (const { phone } of rows) if (!phone.startsWith('+5555')) phones.add(phone);
    } catch (err: unknown) {
      this.logger.warn(
        { err, event: 'staff_alert_recipients_failed' },
        'não foi possível listar as contas da equipe; só o número configurado recebe o alerta',
      );
    }
    return [...phones];
  }

  private async sendStaffQueueAlert(data: WhatsappOutboundJob): Promise<{ status: string }> {
    const recipients = await this.staffAlertRecipients();
    if (recipients.length === 0) return { status: 'DISABLED' };
    if (!data.text || !data.dedupeId) {
      this.logger.warn({ type: data.type }, 'STAFF_QUEUE_ALERT sem texto ou chave — descartado');
      return { status: 'INVALID' };
    }
    let sent = 0;
    const studentsByPhone = await this.studentsByPhone(recipients);
    for (const to of recipients) {
      const recipient = createHash('sha256').update(to).digest('hex').slice(0, 16);
      const markerKey = this.keys.global('wa-sent', data.type, `${data.dedupeId}.${recipient}`);
      if ((await this.redis.exists(markerKey)) === 1) continue;
      await this.transport.send({ to, text: data.text });
      await this.redis.set(markerKey, '1', 'EX', SENT_MARKER_TTL_SECONDS);
      const studentId = studentsByPhone.get(to);
      if (studentId) await this.recordOutbound(studentId, data.text, data.type);
      sent += 1;
    }
    return { status: sent > 0 ? 'SENT' : 'ALREADY_SENT' };
  }

  private async studentsByPhone(phones: readonly string[]): Promise<Map<string, string>> {
    if (phones.length === 0) return new Map();
    try {
      const rows = await this.db.runAsSystem((tx) =>
        tx
          .select({ id: users.id, phone: users.phoneNumber })
          .from(users)
          .where(
            and(
              inArray(users.phoneNumber, [...phones]),
              eq(users.role, 'USER'),
              isNull(users.anonymizedAt),
            ),
          ),
      );
      return new Map(rows.map((row) => [row.phone, row.id]));
    } catch (err: unknown) {
      this.logger.warn({ err, event: 'staff_alert_students_failed' }, 'alunos da equipe não lidos');
      return new Map();
    }
  }

  private async buildText(data: WhatsappOutboundJob): Promise<string | null> {
    switch (data.type) {
      case 'CONFIRMATION':
        return confirmationMessage(await this.resolveFirstName(data.userId));
      case 'CONFIRMATION_CARE':
        return confirmationCareMessage(await this.resolveFirstName(data.userId));
      case 'CONVERSATION_MESSAGE':
      case 'CHECKIN_MESSAGE':
      case 'TRAINING_LINK':
      case 'CONSENT_STATUS':
      case 'MANUAL_MESSAGE':
        return data.text ?? null;
      case 'PHONE_VERIFICATION':
      case 'STAFF_QUEUE_ALERT':
      case 'TYPING':
        return null;
    }
  }

  private async resolveFirstName(userId: string | null): Promise<string | null> {
    if (!userId) return null;
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1),
    );
    return row?.name?.trim().split(/\s+/)[0] ?? null;
  }

  private async resolvePhone(userId: string): Promise<string | null> {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ phoneNumber: users.phoneNumber })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    );
    return row?.phoneNumber ?? null;
  }
}
