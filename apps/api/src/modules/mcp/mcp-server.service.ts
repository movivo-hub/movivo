import { Injectable } from '@nestjs/common';
import { CONTENT_PILLARS, POST_FORMATS } from '@movivo/shared';
import { and, asc, gte, isNull, lt } from 'drizzle-orm';
import { z } from 'zod';

import { socialPosts } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { withoutEmDash } from '../../core/text/punctuation';
import { IdeaAssistantService } from '../social-calendar/idea-assistant.service';
import { loadMarketingSnapshot } from '../social-calendar/marketing-context';
import {
  buildSocialSystemPrompt,
  SocialCalendarService,
} from '../social-calendar/social-calendar.service';
import type { McpPrincipal } from './mcp-oauth.service';

export const SUPPORTED_PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26'] as const;
const SERVER_VERSION = '1.0.0';

interface JsonRpcRequest {
  jsonrpc: '2.0';
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}

type JsonRpcResponse =
  | { jsonrpc: '2.0'; id: string | number | null; result: unknown }
  | { jsonrpc: '2.0'; id: string | number | null; error: { code: number; message: string } };

const ideaInput = z.object({
  titulo: z.string().trim().min(1).max(200),
  angulo: z.string().trim().max(600).default(''),
  formato: z.enum(POST_FORMATS).catch('FEED'),
  pilar: z.enum(CONTENT_PILLARS).catch('EDUCACAO'),
});

const TOOLS = [
  {
    name: 'ver_retrato_marketing',
    title: 'Ver o retrato do marketing',
    description:
      'Redes da MOVIVO com os números dos últimos meses, a agenda dos próximos 45 dias, o banco de ideias e o equilíbrio de pilares dos últimos 60 dias. Use antes de sugerir posts.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'ver_calendario',
    title: 'Ver o calendário de um mês',
    description: 'Posts agendados em um mês (título, data, redes, formato, pilar e situação).',
    inputSchema: {
      type: 'object',
      properties: {
        mes: { type: 'string', pattern: '^\\d{4}-\\d{2}$', description: 'Mês no formato AAAA-MM.' },
      },
      required: ['mes'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'ver_ideias_anteriores',
    title: 'Ver ideias das conversas anteriores',
    description:
      'Ideias sugeridas nas conversas recentes (no painel ou por aqui), para retomar o contexto e não repetir.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true, openWorldHint: false },
  },
  {
    name: 'salvar_ideias',
    title: 'Salvar ideias no calendário',
    description:
      'Grava ideias de post no calendário editorial da MOVIVO: no banco de ideias (padrão) ou como rascunho. Só salve o que a pessoa pediu para salvar.',
    inputSchema: {
      type: 'object',
      properties: {
        ideias: {
          type: 'array',
          minItems: 1,
          maxItems: 20,
          items: {
            type: 'object',
            properties: {
              titulo: { type: 'string', maxLength: 200 },
              angulo: { type: 'string', maxLength: 600, description: 'Ângulo e gancho do post.' },
              formato: { type: 'string', enum: [...POST_FORMATS] },
              pilar: { type: 'string', enum: [...CONTENT_PILLARS] },
            },
            required: ['titulo'],
            additionalProperties: false,
          },
        },
        destino: {
          type: 'string',
          enum: ['BANCO_DE_IDEIAS', 'RASCUNHO'],
          default: 'BANCO_DE_IDEIAS',
        },
        conversa: {
          type: 'string',
          maxLength: 120,
          description: 'Título curto da conversa no histórico.',
        },
      },
      required: ['ideias'],
      additionalProperties: false,
    },
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: false,
    },
  },
  {
    name: 'registrar_resumo',
    title: 'Registrar o resumo da conversa',
    description:
      'Guarda no histórico da MOVIVO um resumo do que foi discutido (pesquisas, tendências, decisões), para a equipe não perder o contexto. Use ao fim da conversa ou quando a pessoa pedir.',
    inputSchema: {
      type: 'object',
      properties: {
        resumo: { type: 'string', minLength: 1, maxLength: 8000 },
        conversa: {
          type: 'string',
          maxLength: 120,
          description: 'Título curto da conversa no histórico.',
        },
      },
      required: ['resumo'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false, openWorldHint: false },
  },
] as const;

const INSTRUCTIONS = [
  'Conector de marketing da MOVIVO (calendário editorial). Use as ferramentas para ler o retrato das redes, a agenda e as ideias, e para salvar ideias no calendário.',
  'Regras de conteúdo da marca:',
  buildSocialSystemPrompt()
    .split('\n')
    .filter((line) => !/JSON/.test(line))
    .join('\n'),
  'Ao terminar uma conversa útil, registre um resumo com registrar_resumo para a equipe não perder o contexto.',
].join('\n');

@Injectable()
export class McpServerService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly ideas: IdeaAssistantService,
    private readonly calendar: SocialCalendarService,
  ) {}

  async handle(
    body: unknown,
    principal: McpPrincipal,
  ): Promise<JsonRpcResponse | JsonRpcResponse[] | null> {
    if (Array.isArray(body)) {
      const results = (
        await Promise.all(body.slice(0, 20).map((item) => this.one(item, principal)))
      ).filter((item): item is JsonRpcResponse => item !== null);
      return results.length ? results : null;
    }
    return this.one(body, principal);
  }

  private async one(raw: unknown, principal: McpPrincipal): Promise<JsonRpcResponse | null> {
    const message = raw as Partial<JsonRpcRequest>;
    if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
      return { jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Requisição inválida.' } };
    }
    const id = message.id ?? null;
    const isNotification = message.id === undefined;
    try {
      const result = await this.dispatch(message.method, message.params ?? {}, principal);
      return isNotification ? null : { jsonrpc: '2.0', id, result };
    } catch (error) {
      if (isNotification) return null;
      if (error instanceof RpcError)
        return { jsonrpc: '2.0', id, error: { code: error.code, message: error.message } };
      return { jsonrpc: '2.0', id, error: { code: -32603, message: 'Erro interno.' } };
    }
  }

  private async dispatch(method: string, params: Record<string, unknown>, principal: McpPrincipal) {
    switch (method) {
      case 'initialize': {
        const requested = typeof params.protocolVersion === 'string' ? params.protocolVersion : '';
        return {
          protocolVersion: (SUPPORTED_PROTOCOLS as readonly string[]).includes(requested)
            ? requested
            : SUPPORTED_PROTOCOLS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: {
            name: 'movivo-marketing',
            title: 'MOVIVO · Marketing',
            version: SERVER_VERSION,
          },
          instructions: INSTRUCTIONS,
        };
      }
      case 'ping':
        return {};
      case 'tools/list':
        return { tools: TOOLS };
      case 'tools/call':
        return this.callTool(params, principal);
      default:
        if (method.startsWith('notifications/')) return {};
        throw new RpcError(-32601, `Método não suportado: ${method}`);
    }
  }

  private async callTool(params: Record<string, unknown>, principal: McpPrincipal) {
    const name = typeof params.name === 'string' ? params.name : '';
    const args = (params.arguments ?? {}) as Record<string, unknown>;
    try {
      const output = await this.run(name, args, principal);
      return {
        content: [{ type: 'text', text: JSON.stringify(output, null, 2) }],
        structuredContent: output,
        isError: false,
      };
    } catch (error) {
      if (error instanceof RpcError) throw error;
      const text = error instanceof Error ? error.message : 'Falha ao executar a ferramenta.';
      return { content: [{ type: 'text', text }], isError: true };
    }
  }

  private async run(
    name: string,
    args: Record<string, unknown>,
    principal: McpPrincipal,
  ): Promise<Record<string, unknown>> {
    switch (name) {
      case 'ver_retrato_marketing':
        return { ...(await loadMarketingSnapshot(this.db)) };
      case 'ver_calendario': {
        const month =
          typeof args.mes === 'string' && /^\d{4}-\d{2}$/.test(args.mes) ? args.mes : null;
        if (!month) throw new Error('Informe o mês no formato AAAA-MM.');
        const start = new Date(`${month}-01T03:00:00Z`);
        const end = new Date(start);
        end.setUTCMonth(end.getUTCMonth() + 1);
        const rows = await this.db.runAsSystem((tx) =>
          tx
            .select()
            .from(socialPosts)
            .where(
              and(
                isNull(socialPosts.deletedAt),
                gte(socialPosts.scheduledAt, start),
                lt(socialPosts.scheduledAt, end),
              ),
            )
            .orderBy(asc(socialPosts.scheduledAt))
            .limit(300),
        );
        return {
          mes: month,
          posts: rows.map((row) => ({
            titulo: row.title,
            data: row.scheduledAt ? new Date(row.scheduledAt).toISOString() : null,
            redes: row.networks,
            formato: row.format,
            pilar: row.pillar,
            situacao: row.status,
          })),
        };
      }
      case 'ver_ideias_anteriores':
        return { ideias: await this.ideas.recentIdeas() };
      case 'salvar_ideias': {
        const parsed = z
          .object({
            ideias: z.array(ideaInput).min(1).max(20),
            destino: z.enum(['BANCO_DE_IDEIAS', 'RASCUNHO']).default('BANCO_DE_IDEIAS'),
            conversa: z.string().trim().max(120).optional(),
          })
          .safeParse(args);
        if (!parsed.success)
          throw new Error('Ideias fora do formato: informe ao menos o título de cada uma.');
        const status = parsed.data.destino === 'RASCUNHO' ? 'DRAFT' : 'IDEA';
        const saved = [];
        for (const idea of parsed.data.ideias) {
          const created = await this.calendar.createPost(principal.actor, {
            title: withoutEmDash(idea.titulo),
            status,
            format: idea.formato,
            pillar: idea.pilar,
            notes: withoutEmDash(idea.angulo),
            networks: [],
          });
          saved.push({
            title: withoutEmDash(idea.titulo),
            angle: withoutEmDash(idea.angulo),
            format: idea.formato,
            pillar: idea.pilar,
            savedPostId: created.data.id,
          });
        }
        const chatId = await this.ideas.connectorChat(
          principal.grantId,
          principal.clientName,
          principal.actor.userId,
          parsed.data.conversa,
        );
        await this.ideas.logConnector(
          chatId,
          'TOOL',
          `${principal.clientName} salvou ${saved.length} ideia(s) ${status === 'DRAFT' ? 'como rascunho' : 'no banco de ideias'}.`,
          saved,
          principal.clientName,
        );
        return {
          salvas: saved.length,
          destino: parsed.data.destino,
          mensagem: 'Ideias gravadas no calendário editorial da MOVIVO.',
        };
      }
      case 'registrar_resumo': {
        const parsed = z
          .object({
            resumo: z.string().trim().min(1).max(8000),
            conversa: z.string().trim().max(120).optional(),
          })
          .safeParse(args);
        if (!parsed.success) throw new Error('Informe o resumo.');
        const chatId = await this.ideas.connectorChat(
          principal.grantId,
          principal.clientName,
          principal.actor.userId,
          parsed.data.conversa,
        );
        await this.ideas.logConnector(
          chatId,
          'ASSISTANT',
          parsed.data.resumo,
          [],
          principal.clientName,
        );
        return { registrado: true };
      }
      default:
        throw new RpcError(-32602, `Ferramenta desconhecida: ${name}`);
    }
  }
}

export class RpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}
