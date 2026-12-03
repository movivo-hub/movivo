import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  controlCenterConversationAiAttendanceInputSchema,
  controlCenterConversationReadInputSchema,
  controlCenterConversationSendInputSchema,
} from '@movivo/shared';
import { and, asc, desc, eq, gte, isNull, lt, ne, or, sql } from 'drizzle-orm';
import type { Redis } from 'ioredis';
import type { z } from 'zod';

import { AttendanceService } from '../../core/database/attendance.service';
import { ConversationMediaStorage } from '../../core/database/conversation-media-storage.service';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { conversations, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { ConversationEventsService } from '../../core/event-bus/conversation-events.service';
import { strictSafeParse } from '../../core/validation/strict-input';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { EVOLUTION_TRANSPORT, type EvolutionTransport } from '../whatsapp/evolution-transport';
import { AuditService } from './audit.service';

const TIMEZONE = 'America/Sao_Paulo' as const;

export const CONVERSATIONS_LIST_LIMIT = 500;
export const MESSAGES_PAGE_DEFAULT = 50;
export const MESSAGES_PAGE_MAX = 100;

const PHOTO_TTL_SECONDS = 6 * 60 * 60;
const NO_PHOTO_TTL_SECONDS = 60 * 60;
const NO_PHOTO = '';

const PHOTO_HOST_SUFFIXES = ['.whatsapp.net', '.whatsapp.com', '.fbcdn.net'] as const;

export function isWhatsappPhotoUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === 'https:' &&
      PHOTO_HOST_SUFFIXES.some((suffix) => url.hostname.endsWith(suffix))
    );
  } catch {
    return false;
  }
}

function mediaOf(row: {
  messageType: string;
  mediaStatus: 'PENDING' | 'READY' | 'FAILED' | null;
  mediaMime: string | null;
  mediaSeconds: number | null;
}) {
  if ((row.messageType !== 'AUDIO' && row.messageType !== 'IMAGE') || !row.mediaStatus) return null;
  return {
    kind: row.messageType,
    status: row.mediaStatus,
    mimeType: row.mediaMime,
    seconds: row.mediaSeconds,
  };
}

@Injectable()
export class ConversationsService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly cipher: HealthCipherService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly redisKeys: RedisKeyBuilder,
    @Inject(EVOLUTION_TRANSPORT) private readonly evolution: EvolutionTransport,
    private readonly attendance: AttendanceService,
    private readonly healthConsent: HealthConsentService,
    private readonly queues: QueueManager,
    private readonly conversationEvents: ConversationEventsService,
    private readonly mediaStorage: ConversationMediaStorage,
  ) {}

  async list(actor: AuthenticatedUser) {
    const lastMessageAt = sql<Date | string>`max(${conversations.createdAt})`;
    const unreadCount = sql<number>`count(*) filter (where ${conversations.direction} = 'INBOUND' and ${conversations.messageType} <> 'SYSTEM' and (${users.conversationReadAt} is null or date_trunc('milliseconds', ${conversations.createdAt}) > ${users.conversationReadAt}))::int`;
    const rows = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const found = await tx
        .select({
          studentId: users.id,
          name: users.name,
          whatsappName: users.whatsappName,
          phoneNumber: users.phoneNumber,
          attendancePausedAt: users.attendancePausedAt,
          unreadCount,
          lastMessageAt,
        })
        .from(conversations)
        .innerJoin(users, eq(users.id, conversations.userId))
        .where(
          and(
            eq(users.role, 'USER'),
            isNull(users.anonymizedAt),
            eq(conversations.hiddenInPanel, false),
          ),
        )
        .groupBy(users.id)
        .orderBy(desc(lastMessageAt))
        .limit(CONVERSATIONS_LIST_LIMIT);
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'CONVERSATIONS_LIST_VIEWED',
        entityType: 'conversation_list',
        entityId: actor.userId,
        changes: { purpose: 'control_center_list', role: actor.role, recordCount: found.length },
      });
      return found;
    });
    return this.envelope({
      conversations: rows.map(
        ({ whatsappName, lastMessageAt: last, name, attendancePausedAt, ...row }) => ({
          ...row,
          name: name ?? whatsappName ?? null,
          lastMessageAt: new Date(last).toISOString(),
          aiPaused: attendancePausedAt !== null,
        }),
      ),
    });
  }

  async messages(
    actor: AuthenticatedUser,
    studentId: string,
    before?: Date,
    limit?: number,
    after?: Date,
    id?: string,
  ) {
    const pageSize = Math.min(Math.max(limit ?? MESSAGES_PAGE_DEFAULT, 1), MESSAGES_PAGE_MAX);
    const loaded = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const [student] = await tx
        .select({
          id: users.id,
          name: users.name,
          whatsappName: users.whatsappName,
          phoneNumber: users.phoneNumber,
        })
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, 'USER')))
        .limit(1);
      if (!student) throw new NotFoundException('Aluno não encontrado.');
      const rows = await tx
        .select({
          id: conversations.id,
          direction: conversations.direction,
          messageType: conversations.messageType,
          content: conversations.content,
          createdAt: conversations.createdAt,
          origin: conversations.origin,
          mediaStatus: conversations.mediaStatus,
          mediaMime: conversations.mediaMime,
          mediaSeconds: conversations.mediaSeconds,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.userId, studentId),
            eq(conversations.hiddenInPanel, false),
            id ? eq(conversations.id, id) : undefined,
            before ? lt(conversations.createdAt, before) : undefined,
            after ? gte(conversations.createdAt, after) : undefined,
          ),
        )
        .orderBy(
          ...(after
            ? [asc(conversations.createdAt), asc(conversations.id)]
            : [desc(conversations.createdAt), desc(conversations.id)]),
        )
        .limit(pageSize + 1);
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: studentId,
        action: 'HEALTH_DATA_VIEWED',
        entityType: 'student_conversation',
        entityId: studentId,
        changes: {
          purpose: 'conversation_review',
          role: actor.role,
          page: id ? 'single' : after ? 'newer' : before ? 'older' : 'latest',
        },
      });
      return { student, rows };
    });

    const hasMore = loaded.rows.length > pageSize;
    const slice = loaded.rows.slice(0, pageSize);
    const page = after ? slice : slice.reverse();
    const messages = await Promise.all(
      page.map(async (row) => ({
        id: row.id,
        direction: row.direction,
        messageType: row.messageType,
        content: await this.cipher.decryptText(row.content).catch(() => '[mensagem indisponível]'),
        createdAt: row.createdAt.toISOString(),
        origin: row.origin,
        media: mediaOf(row),
      })),
    );
    return this.envelope({
      student: {
        id: loaded.student.id,
        name: loaded.student.name ?? loaded.student.whatsappName ?? null,
        phoneNumber: loaded.student.phoneNumber,
      },
      messages,
      olderCursor: !after && hasMore && page[0] ? page[0].createdAt.toISOString() : null,
    });
  }

  async setAiAttendance(actor: AuthenticatedUser, studentId: string, input: unknown) {
    const { paused } = this.parse(controlCenterConversationAiAttendanceInputSchema, input);
    await this.requireStudent(actor, studentId);
    const changed = await this.attendance.setPaused(studentId, paused);
    if (changed) this.conversationEvents.emitAttendance(studentId, paused);
    await this.db.runAsUser(actor.userId, actor.role, (tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: studentId,
        action: paused ? 'COACH_ATTENDANCE_PAUSED' : 'COACH_ATTENDANCE_RESUMED',
        entityType: 'student_conversation',
        entityId: studentId,
        changes: { purpose: 'manual_attendance', role: actor.role, changed },
      }),
    );
    return this.envelope({ studentId, aiPaused: paused });
  }

  async sendMessage(actor: AuthenticatedUser, studentId: string, input: unknown) {
    const { text } = this.parse(controlCenterConversationSendInputSchema, input);
    await this.requireStudent(actor, studentId);
    if (!(await this.attendance.isPaused(studentId))) {
      throw new ConflictException('Pause o atendimento automático antes de escrever para o aluno.');
    }
    if (!(await this.healthConsent.hasActiveForUser(studentId))) {
      throw new ConflictException(
        'O aluno não tem consentimento de dados de saúde vigente. Não é possível enviar mensagem.',
      );
    }

    const content = await this.cipher.encryptText(text);
    const [row] = await this.db.runAsUser(studentId, 'USER', (tx) =>
      tx
        .insert(conversations)
        .values({
          userId: studentId,
          direction: 'OUTBOUND',
          origin: 'PROFESSIONAL',
          sourceType: 'MANUAL_MESSAGE',
          content,
        })
        .returning({ id: conversations.id, createdAt: conversations.createdAt }),
    );
    if (!row) throw new ConflictException('Não foi possível registrar a mensagem.');

    const job: WhatsappOutboundJob = {
      userId: studentId,
      type: 'MANUAL_MESSAGE',
      text,
      dedupeId: row.id,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'manual-message', job, {
      jobId: `manual-message_${row.id}`,
    });
    await this.db.runAsUser(actor.userId, actor.role, (tx) =>
      this.audit.append(tx, {
        actorId: actor.userId,
        userId: studentId,
        action: 'CONVERSATION_MESSAGE_SENT',
        entityType: 'student_conversation',
        entityId: row.id,
        changes: { purpose: 'manual_attendance', role: actor.role, length: text.length },
      }),
    );
    this.conversationEvents.emitMessage(studentId, 'OUTBOUND', row.id);
    return this.envelope({
      message: {
        id: row.id,
        direction: 'OUTBOUND' as const,
        messageType: 'TEXT' as const,
        content: text,
        createdAt: row.createdAt.toISOString(),
        origin: 'PROFESSIONAL' as const,
        media: null,
      },
    });
  }

  async markRead(actor: AuthenticatedUser, studentId: string, input: unknown) {
    const { upTo } = this.parse(controlCenterConversationReadInputSchema, input);
    await this.requireStudent(actor, studentId);
    const now = new Date();
    const readUpTo = upTo && new Date(upTo) < now ? upTo : now.toISOString();
    await this.db.runAsSystem((tx) =>
      tx
        .update(users)
        .set({
          conversationReadAt: sql`GREATEST(COALESCE(${users.conversationReadAt}, '-infinity'::timestamptz), ${readUpTo}::timestamptz)`,
        })
        .where(and(eq(users.id, studentId), eq(users.role, 'USER'))),
    );
    const [row] = await this.db.runAsUser(actor.userId, actor.role, (tx) =>
      tx
        .select({ unread: sql<number>`count(*)::int` })
        .from(conversations)
        .innerJoin(users, eq(users.id, conversations.userId))
        .where(
          and(
            eq(conversations.userId, studentId),
            eq(conversations.hiddenInPanel, false),
            eq(conversations.direction, 'INBOUND'),
            ne(conversations.messageType, 'SYSTEM'),
            or(
              isNull(users.conversationReadAt),
              sql`date_trunc('milliseconds', ${conversations.createdAt}) > ${users.conversationReadAt}`,
            ),
          ),
        ),
    );
    const unreadCount = row?.unread ?? 0;
    this.conversationEvents.emitRead(studentId, unreadCount);
    return this.envelope({ studentId, unreadCount });
  }

  private async requireStudent(actor: AuthenticatedUser, studentId: string): Promise<void> {
    const [student] = await this.db.runAsUser(actor.userId, actor.role, (tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, 'USER'), isNull(users.anonymizedAt)))
        .limit(1),
    );
    if (!student) throw new NotFoundException('Aluno não encontrado.');
  }

  private parse<T>(schema: z.ZodType<T>, input: unknown): T {
    const result = strictSafeParse(schema, input);
    if (!result.success) {
      throw new BadRequestException(result.error.issues[0]?.message ?? 'Corpo inválido.');
    }
    return result.data;
  }

  async media(actor: AuthenticatedUser, studentId: string, messageId: string) {
    const row = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const [found] = await tx
        .select({
          mediaPath: conversations.mediaPath,
          mediaMime: conversations.mediaMime,
          mediaStatus: conversations.mediaStatus,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.id, messageId),
            eq(conversations.userId, studentId),
            eq(conversations.hiddenInPanel, false),
          ),
        )
        .limit(1);
      if (found?.mediaPath) {
        await this.audit.append(tx, {
          actorId: actor.userId,
          userId: studentId,
          action: 'HEALTH_DATA_VIEWED',
          entityType: 'student_conversation_media',
          entityId: messageId,
          changes: { purpose: 'conversation_media_review', role: actor.role },
        });
      }
      return found;
    });
    if (!row?.mediaPath || row.mediaStatus !== 'READY' || !row.mediaMime) {
      throw new NotFoundException('Mídia não encontrada.');
    }
    const bytes = await this.mediaStorage.read(row.mediaPath);
    if (!bytes) throw new NotFoundException('Mídia não encontrada.');
    return { bytes, mimeType: row.mediaMime };
  }

  async photoUrl(actor: AuthenticatedUser, studentId: string): Promise<{ url: string | null }> {
    const phone = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const [row] = await tx
        .select({ phoneNumber: users.phoneNumber })
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, 'USER')))
        .limit(1);
      return row?.phoneNumber ?? null;
    });
    if (!phone) throw new NotFoundException('Aluno não encontrado.');

    const key = this.redisKeys.forUser(studentId, 'wa-photo');
    const cached = await this.redis.get(key).catch(() => null);
    if (cached !== null) return { url: cached === NO_PHOTO ? null : cached };

    const fetched = (await this.evolution.fetchProfilePictureUrl?.(phone)) ?? null;
    const url = fetched && isWhatsappPhotoUrl(fetched) ? fetched : null;
    await this.redis
      .set(key, url ?? NO_PHOTO, 'EX', url ? PHOTO_TTL_SECONDS : NO_PHOTO_TTL_SECONDS)
      .catch(() => undefined);
    return { url };
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
