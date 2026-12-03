import { Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import { conversations, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { ConversationEventsService } from '../../core/event-bus/conversation-events.service';
import type { RedisKeyBuilder } from '../../core/redis';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import type { MirrorCapture } from './inbound/inbound-message';

export const PHONE_CONFIRM_DELAY_MS = 15_000;

export const LATE_DELIVERY_MS = 5_000;

export function mirrorCreatedAt(sentAt: Date | undefined, now = Date.now()): Date | undefined {
  if (!sentAt) return undefined;
  const lag = now - sentAt.getTime();
  return lag > LATE_DELIVERY_MS ? sentAt : undefined;
}

export interface WhatsappMirrorJob {
  readonly conversationId: string;
  readonly userId: string;
  readonly messageId: string;
  readonly fromMe: boolean;
  readonly mediaKey?: string;
}

export function apiSentKey(keys: RedisKeyBuilder, messageId: string): string {
  return keys.global('wa-api-sent', createHash('sha256').update(messageId).digest('hex'));
}

@Injectable()
export class WhatsappMirrorService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly queues: QueueManager,
    private readonly conversationEvents: ConversationEventsService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(WhatsappMirrorService.name);
  }

  async capture(event: MirrorCapture): Promise<void> {
    try {
      const [owner] = await this.db.runAsSystem((tx) =>
        tx.select({ id: users.id }).from(users).where(eq(users.phoneNumber, event.phone)).limit(1),
      );
      if (!owner) return;
      const userId = owner.id;

      const isMedia = event.kind !== 'TEXT';
      const content = await this.cipher.encryptText(event.text);
      const createdAt = mirrorCreatedAt(event.sentAt);
      const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
        tx
          .insert(conversations)
          .values({
            userId,
            direction: event.fromMe ? 'OUTBOUND' : 'INBOUND',
            origin: event.fromMe ? 'PROFESSIONAL' : 'STUDENT',
            sourceType: event.fromMe ? 'PHONE_MESSAGE' : null,
            messageType: event.kind,
            content,
            whatsappMsgId: event.messageId,
            mirror: true,
            hiddenInPanel: event.fromMe,
            mediaStatus: isMedia ? 'PENDING' : null,
            mediaSeconds: event.seconds ?? null,
            ...(createdAt ? { createdAt } : {}),
          })
          .onConflictDoNothing({ target: conversations.whatsappMsgId })
          .returning({ id: conversations.id }),
      );
      if (!row) return;

      if (event.fromMe || isMedia) {
        const job: WhatsappMirrorJob = {
          conversationId: row.id,
          userId,
          messageId: event.messageId,
          fromMe: event.fromMe,
          ...(isMedia && event.mediaKey ? { mediaKey: event.mediaKey } : {}),
        };
        await this.queues.enqueue(QUEUE.whatsappMirror, 'mirror', job, {
          jobId: `mirror_${row.id}`,
          ...(event.fromMe ? { delay: PHONE_CONFIRM_DELAY_MS } : {}),
        });
      } else {
        this.conversationEvents.emitMessage(userId, 'INBOUND', row.id);
      }
    } catch (err: unknown) {
      this.logger.warn(
        { err, event: 'whatsapp_mirror_capture_failed' },
        'mensagem não foi espelhada no histórico de conversas',
      );
    }
  }

  async attachTranscript(userId: string, messageId: string, transcript: string): Promise<void> {
    try {
      const content = await this.cipher.encryptText(transcript);
      await this.db.runAsUser(userId, 'USER', (tx) =>
        tx
          .update(conversations)
          .set({ content })
          .where(and(eq(conversations.userId, userId), eq(conversations.whatsappMsgId, messageId))),
      );
    } catch (err: unknown) {
      this.logger.warn(
        { err, userId, event: 'whatsapp_mirror_transcript_failed' },
        'transcrição não foi anexada ao áudio espelhado',
      );
    }
  }
}
