import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  type AssistantIdea,
  CONTENT_PILLARS,
  POST_FORMATS,
  ideaChatCreateInputSchema,
  ideaChatMessageInputSchema,
  ideaChatUpdateInputSchema,
  ideaSaveInputSchema,
  ideaSchema,
  type IdeaChatDetailResponse,
  type IdeaChatListResponse,
  type IdeaChatMessage,
  type IdeaChatSummary,
} from '@movivo/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { z } from 'zod';

import { ModelGateway } from '../../core/ai/model-gateway';
import { AppConfigService } from '../../core/config';
import { ideaChatMessages, ideaChats, staff, type StoredIdea } from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { withoutEmDash } from '../../core/text/punctuation';
import { strictSafeParse } from '../../core/validation/strict-input';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { AuditService } from '../admin/audit.service';
import {
  describeSnapshot,
  geminiFailureMessage,
  geminiRoutes,
  loadMarketingSnapshot,
} from './marketing-context';
import { buildSocialSystemPrompt, SocialCalendarService } from './social-calendar.service';

const TIMEZONE = 'America/Sao_Paulo' as const;
const HISTORY_TURNS = 30;
const DEFAULT_TITLE = 'Nova conversa';

const ASSISTANT_RULES = [
  'Você é o assistente de ideias do calendário editorial da MOVIVO. Converse em português do Brasil, direto e útil.',
  'Use o retrato do marketing enviado (redes, números, agenda e banco de ideias) para não repetir o que já existe e para equilibrar os pilares.',
  'Quando sugerir posts, devolva cada um como ideia estruturada; quando a pessoa só conversar, responda sem ideias.',
  `Formato da resposta, SEMPRE em JSON válido e nada fora dele: {"reply": "texto da resposta", "ideas": [{"title": "...", "angle": "uma ou duas frases com o ângulo e o gancho", "format": um de ${POST_FORMATS.join('|')}, "pillar": um de ${CONTENT_PILLARS.join('|')}}]}.`,
  'No máximo 10 ideias por resposta.',
].join('\n');

const replySchema = z.object({
  reply: z.string().default(''),
  ideas: z.array(z.unknown()).default([]),
});

type ChatRow = typeof ideaChats.$inferSelect;
type MessageRow = typeof ideaChatMessages.$inferSelect;

function cleanIdeas(raw: unknown[]): StoredIdea[] {
  const ideas: StoredIdea[] = [];
  for (const item of raw.slice(0, 10)) {
    const parsed = ideaSchema.safeParse(item);
    if (!parsed.success) continue;
    ideas.push({
      title: withoutEmDash(parsed.data.title),
      angle: withoutEmDash(parsed.data.angle),
      format: parsed.data.format,
      pillar: parsed.data.pillar,
      savedPostId: null,
    });
  }
  return ideas;
}

@Injectable()
export class IdeaAssistantService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly audit: AuditService,
    private readonly gateway: ModelGateway,
    private readonly config: AppConfigService,
    private readonly calendar: SocialCalendarService,
  ) {}

  async list(archived: boolean): Promise<IdeaChatListResponse> {
    const chats = await this.db.runAsSystem(async (tx) => {
      const rows = await tx
        .select({ chat: ideaChats, createdByName: staff.name })
        .from(ideaChats)
        .leftJoin(staff, eq(staff.id, ideaChats.createdBy))
        .where(archived ? isNotNull(ideaChats.archivedAt) : isNull(ideaChats.archivedAt))
        .orderBy(desc(ideaChats.lastMessageAt))
        .limit(200);
      const counts = await this.ideaCounts(
        tx,
        rows.map((row) => row.chat.id),
      );
      return rows.map((row) => this.summary(row.chat, row.createdByName, counts.get(row.chat.id)));
    });
    return this.envelope({
      chats,
      geminiReady: Boolean(this.config.llm.geminiApiKey),
      geminiModel: this.config.llm.geminiModel,
    });
  }

  async detail(id: string): Promise<IdeaChatDetailResponse> {
    return this.envelope(await this.db.runAsSystem((tx) => this.load(tx, id)));
  }

  async create(actor: AuthenticatedUser, body: unknown): Promise<IdeaChatDetailResponse> {
    const input = this.parse(ideaChatCreateInputSchema, body ?? {});
    return this.envelope(
      await this.db.runAsSystem(async (tx) => {
        const [chat] = await tx
          .insert(ideaChats)
          .values({
            title: input.title || DEFAULT_TITLE,
            channel: 'PANEL',
            createdBy: actor.userId,
          })
          .returning();
        if (!chat) throw new BadRequestException('Não foi possível criar a conversa.');
        return this.load(tx, chat.id);
      }),
    );
  }

  async send(id: string, body: unknown): Promise<IdeaChatDetailResponse> {
    const input = this.parse(ideaChatMessageInputSchema, body);
    const { chat, history } = await this.db.runAsSystem(async (tx) => {
      const current = await this.chat(tx, id);
      if (current.channel !== 'PANEL') {
        throw new BadRequestException('Conversas do conector continuam no Claude ou no ChatGPT.');
      }
      if (current.archivedAt) throw new ConflictException('Desarquive a conversa para continuar.');
      await tx
        .insert(ideaChatMessages)
        .values({ chatId: id, role: 'USER', content: input.content });
      const updates: Partial<ChatRow> = { lastMessageAt: new Date(), updatedAt: new Date() };
      if (current.title === DEFAULT_TITLE) updates.title = input.content.slice(0, 60);
      await tx.update(ideaChats).set(updates).where(eq(ideaChats.id, id));
      const rows = await tx
        .select()
        .from(ideaChatMessages)
        .where(eq(ideaChatMessages.chatId, id))
        .orderBy(desc(ideaChatMessages.createdAt))
        .limit(HISTORY_TURNS);
      return { chat: current, history: rows.reverse() };
    });

    const snapshot = describeSnapshot(await loadMarketingSnapshot(this.db));
    const system = `${buildSocialSystemPrompt()}\n\n${ASSISTANT_RULES}\n\nRetrato atual do marketing:\n${snapshot}`;
    const messages = history
      .filter((message) => message.role !== 'TOOL' && !message.failed)
      .map((message) => ({
        role: message.role === 'USER' ? ('user' as const) : ('assistant' as const),
        content:
          message.role === 'USER'
            ? message.content
            : JSON.stringify({ reply: message.content, ideas: message.ideas }),
      }));

    let reply: { content: string; ideas: StoredIdea[]; model: string | null; failed: boolean };
    try {
      const result = await this.gateway.complete({
        tier: 'STANDARD',
        taskId: 'marketing.idea_chat',
        promptVersion: createHash('sha256').update(ASSISTANT_RULES).digest('hex').slice(0, 16),
        userId: null,
        dataClass: 'NON_HEALTH',
        system,
        messages,
        json: true,
        routeOverrides: geminiRoutes(this.config),
      });
      const parsed = replySchema.safeParse(this.json(result.text));
      reply = parsed.success
        ? {
            content: withoutEmDash(parsed.data.reply).slice(0, 8000) || 'Aqui estão as ideias.',
            ideas: cleanIdeas(parsed.data.ideas),
            model: result.model,
            failed: false,
          }
        : {
            content: withoutEmDash(result.text).slice(0, 8000),
            ideas: [],
            model: result.model,
            failed: false,
          };
    } catch (error) {
      reply = { content: geminiFailureMessage(error), ideas: [], model: null, failed: true };
    }

    return this.envelope(
      await this.db.runAsSystem(async (tx) => {
        await tx.insert(ideaChatMessages).values({
          chatId: chat.id,
          role: 'ASSISTANT',
          content: reply.content,
          ideas: reply.ideas,
          model: reply.model,
          failed: reply.failed,
        });
        await tx
          .update(ideaChats)
          .set({ lastMessageAt: new Date() })
          .where(eq(ideaChats.id, chat.id));
        return this.load(tx, chat.id);
      }),
    );
  }

  async update(
    actor: AuthenticatedUser,
    id: string,
    body: unknown,
  ): Promise<IdeaChatDetailResponse> {
    const input = this.parse(ideaChatUpdateInputSchema, body);
    return this.envelope(
      await this.db.runAsSystem(async (tx) => {
        await this.chat(tx, id);
        const values: Partial<ChatRow> = { updatedAt: new Date() };
        if (input.title !== undefined) values.title = withoutEmDash(input.title);
        if (input.archived !== undefined) values.archivedAt = input.archived ? new Date() : null;
        await tx.update(ideaChats).set(values).where(eq(ideaChats.id, id));
        if (input.archived !== undefined) {
          await this.log(
            tx,
            actor,
            input.archived ? 'marketing.idea_chat.archive' : 'marketing.idea_chat.unarchive',
            id,
            {},
          );
        }
        return this.load(tx, id);
      }),
    );
  }

  async remove(actor: AuthenticatedUser, id: string) {
    await this.db.runAsSystem(async (tx) => {
      const chat = await this.chat(tx, id);
      await tx.delete(ideaChats).where(eq(ideaChats.id, id));
      await this.log(tx, actor, 'marketing.idea_chat.delete', id, {
        title: chat.title,
        channel: chat.channel,
      });
    });
    return this.envelope({
      message: 'Conversa excluída. As ideias já salvas no calendário continuam lá.',
    });
  }

  async saveIdea(actor: AuthenticatedUser, chatId: string, body: unknown) {
    const input = this.parse(ideaSaveInputSchema, body);
    const { message, idea } = await this.db.runAsSystem(async (tx) => {
      await this.chat(tx, chatId);
      const [row] = await tx
        .select()
        .from(ideaChatMessages)
        .where(and(eq(ideaChatMessages.id, input.messageId), eq(ideaChatMessages.chatId, chatId)));
      const found = row?.ideas[input.index];
      if (!row || !found) throw new NotFoundException('Ideia não encontrada nesta conversa.');
      if (found.savedPostId) throw new ConflictException('Esta ideia já foi salva no calendário.');
      return { message: row, idea: found };
    });
    const created = await this.calendar.createPost(actor, {
      title: idea.title.slice(0, 200),
      status: input.status,
      format: idea.format,
      pillar: idea.pillar,
      notes: idea.angle.slice(0, 2000),
      networks: [],
    });
    const postId = created.data.id;
    await this.db.runAsSystem((tx) =>
      tx
        .update(ideaChatMessages)
        .set({
          ideas: message.ideas.map((item, index) =>
            index === input.index ? { ...item, savedPostId: postId } : item,
          ),
        })
        .where(eq(ideaChatMessages.id, message.id)),
    );
    return this.envelope({
      message:
        input.status === 'DRAFT'
          ? 'Rascunho criado no calendário. Escolha as redes e a data ao abrir o post.'
          : 'Ideia salva no banco de ideias.',
      postId,
    });
  }

  async connectorChat(
    grantId: string,
    clientName: string,
    staffId: string,
    title?: string,
  ): Promise<string> {
    return this.db.runAsSystem(async (tx) => {
      const [existing] = await tx
        .select()
        .from(ideaChats)
        .where(
          and(
            eq(ideaChats.grantId, grantId),
            eq(ideaChats.channel, 'CONNECTOR'),
            isNull(ideaChats.archivedAt),
            sql`(${ideaChats.createdAt} at time zone ${TIMEZONE})::date = (now() at time zone ${TIMEZONE})::date`,
          ),
        )
        .orderBy(desc(ideaChats.createdAt))
        .limit(1);
      if (existing) {
        if (title && existing.title.startsWith(`${clientName} ·`)) {
          await tx
            .update(ideaChats)
            .set({ title: withoutEmDash(title).slice(0, 120) })
            .where(eq(ideaChats.id, existing.id));
        }
        return existing.id;
      }
      const day = new Intl.DateTimeFormat('pt-BR', {
        dateStyle: 'short',
        timeZone: TIMEZONE,
      }).format(new Date());
      const [created] = await tx
        .insert(ideaChats)
        .values({
          title: title
            ? withoutEmDash(title).slice(0, 120)
            : `${clientName} · ${day}`.slice(0, 120),
          channel: 'CONNECTOR',
          clientName: clientName.slice(0, 120),
          grantId,
          createdBy: staffId,
        })
        .returning({ id: ideaChats.id });
      if (!created) throw new BadRequestException('Não foi possível registrar a conversa.');
      return created.id;
    });
  }

  async logConnector(
    chatId: string,
    role: 'ASSISTANT' | 'TOOL',
    content: string,
    ideas: StoredIdea[] = [],
    model: string | null = null,
  ): Promise<void> {
    await this.db.runAsSystem(async (tx) => {
      await tx.insert(ideaChatMessages).values({
        chatId,
        role,
        content: withoutEmDash(content).slice(0, 20000),
        ideas,
        model,
      });
      await tx.update(ideaChats).set({ lastMessageAt: new Date() }).where(eq(ideaChats.id, chatId));
    });
  }

  async recentIdeas(limit = 40): Promise<{ chat: string; at: string; idea: AssistantIdea }[]> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({
          title: ideaChats.title,
          ideas: ideaChatMessages.ideas,
          at: ideaChatMessages.createdAt,
        })
        .from(ideaChatMessages)
        .innerJoin(ideaChats, eq(ideaChats.id, ideaChatMessages.chatId))
        .where(
          and(isNull(ideaChats.archivedAt), sql`jsonb_array_length(${ideaChatMessages.ideas}) > 0`),
        )
        .orderBy(desc(ideaChatMessages.createdAt))
        .limit(50),
    );
    const out: { chat: string; at: string; idea: AssistantIdea }[] = [];
    for (const row of rows) {
      for (const idea of row.ideas) {
        if (out.length >= limit) return out;
        out.push({
          chat: row.title,
          at: new Date(row.at).toISOString(),
          idea: {
            title: idea.title,
            angle: idea.angle,
            format: idea.format as AssistantIdea['format'],
            pillar: idea.pillar as AssistantIdea['pillar'],
            savedPostId: idea.savedPostId ?? null,
          },
        });
      }
    }
    return out;
  }

  private async chat(tx: TenantTransaction, id: string): Promise<ChatRow> {
    const [chat] = await tx.select().from(ideaChats).where(eq(ideaChats.id, id));
    if (!chat) throw new NotFoundException('Conversa não encontrada.');
    return chat;
  }

  private async load(tx: TenantTransaction, id: string) {
    const [row] = await tx
      .select({ chat: ideaChats, createdByName: staff.name })
      .from(ideaChats)
      .leftJoin(staff, eq(staff.id, ideaChats.createdBy))
      .where(eq(ideaChats.id, id));
    if (!row) throw new NotFoundException('Conversa não encontrada.');
    const messages = await tx
      .select()
      .from(ideaChatMessages)
      .where(eq(ideaChatMessages.chatId, id))
      .orderBy(asc(ideaChatMessages.createdAt))
      .limit(500);
    const counts = await this.ideaCounts(tx, [id]);
    return {
      chat: this.summary(row.chat, row.createdByName, counts.get(id)),
      messages: messages.map((message) => this.message(message)),
    };
  }

  private async ideaCounts(tx: TenantTransaction, ids: string[]) {
    const map = new Map<string, { ideas: number; saved: number }>();
    if (!ids.length) return map;
    const rows = await tx
      .select({ chatId: ideaChatMessages.chatId, ideas: ideaChatMessages.ideas })
      .from(ideaChatMessages)
      .where(
        and(
          inArray(ideaChatMessages.chatId, ids),
          sql`jsonb_array_length(${ideaChatMessages.ideas}) > 0`,
        ),
      );
    for (const row of rows) {
      const current = map.get(row.chatId) ?? { ideas: 0, saved: 0 };
      current.ideas += row.ideas.length;
      current.saved += row.ideas.filter((idea) => idea.savedPostId).length;
      map.set(row.chatId, current);
    }
    return map;
  }

  private summary(
    chat: ChatRow,
    createdByName: string | null,
    counts: { ideas: number; saved: number } | undefined,
  ): IdeaChatSummary {
    return {
      id: chat.id,
      title: chat.title,
      channel: chat.channel,
      clientName: chat.clientName,
      archived: chat.archivedAt !== null,
      ideasCount: counts?.ideas ?? 0,
      savedCount: counts?.saved ?? 0,
      lastMessageAt: new Date(chat.lastMessageAt).toISOString(),
      createdAt: new Date(chat.createdAt).toISOString(),
      createdByName,
    };
  }

  private message(row: MessageRow): IdeaChatMessage {
    return {
      id: row.id,
      role: row.role,
      content: row.content,
      ideas: row.ideas.map((idea) => ({
        title: idea.title,
        angle: idea.angle,
        format: idea.format as AssistantIdea['format'],
        pillar: idea.pillar as AssistantIdea['pillar'],
        savedPostId: idea.savedPostId ?? null,
      })),
      model: row.model,
      failed: row.failed,
      createdAt: new Date(row.createdAt).toISOString(),
    };
  }

  private json(text: string): unknown {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start === -1 || end <= start) return null;
    try {
      return JSON.parse(text.slice(start, end + 1));
    } catch {
      return null;
    }
  }

  private log(
    tx: TenantTransaction,
    actor: AuthenticatedUser,
    action: string,
    entityId: string,
    changes: Record<string, unknown>,
  ) {
    return this.audit.append(tx, {
      actorId: actor.userId,
      userId: actor.userId,
      action,
      entityType: 'idea_chats',
      entityId,
      changes,
    });
  }

  private parse<T>(schema: z.ZodType<T>, body: unknown): T {
    const parsed = strictSafeParse(schema, body);
    if (!parsed.success) {
      throw new BadRequestException({
        code: 'INVALID_INPUT',
        message: parsed.error.issues[0]?.message ?? 'Confira os campos.',
        issues: parsed.error.issues,
      });
    }
    return parsed.data;
  }

  private envelope<T>(data: T) {
    return {
      data,
      meta: { generatedAt: new Date().toISOString(), timezone: TIMEZONE, dataQuality: [] },
    };
  }
}
