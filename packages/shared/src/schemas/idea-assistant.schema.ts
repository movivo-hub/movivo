import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';
import { CONTENT_PILLARS, POST_FORMATS } from './social-calendar.schema';

export const IDEA_CHAT_CHANNELS = ['PANEL', 'CONNECTOR'] as const;
export type IdeaChatChannel = (typeof IDEA_CHAT_CHANNELS)[number];

export const ideaSchema = z.object({
  title: z.string().trim().min(1).max(200),
  angle: z.string().trim().max(600).default(''),
  format: z.enum(POST_FORMATS).catch('FEED'),
  pillar: z.enum(CONTENT_PILLARS).catch('EDUCACAO'),
  savedPostId: z.uuid().nullable().optional(),
});
export type AssistantIdea = z.infer<typeof ideaSchema>;

export const ideaChatSummarySchema = z.object({
  id: z.uuid(),
  title: z.string(),
  channel: z.enum(IDEA_CHAT_CHANNELS),
  clientName: z.string().nullable(),
  archived: z.boolean(),
  ideasCount: z.number().int().nonnegative(),
  savedCount: z.number().int().nonnegative(),
  lastMessageAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  createdByName: z.string().nullable(),
});
export type IdeaChatSummary = z.infer<typeof ideaChatSummarySchema>;

export const ideaChatMessageSchema = z.object({
  id: z.uuid(),
  role: z.enum(['USER', 'ASSISTANT', 'TOOL']),
  content: z.string(),
  ideas: z.array(ideaSchema),
  model: z.string().nullable(),
  failed: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type IdeaChatMessage = z.infer<typeof ideaChatMessageSchema>;

export const ideaChatListResponseSchema = z.object({
  data: z.object({
    chats: z.array(ideaChatSummarySchema),
    geminiReady: z.boolean(),
    geminiModel: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
export type IdeaChatListResponse = z.infer<typeof ideaChatListResponseSchema>;

export const ideaChatDetailResponseSchema = z.object({
  data: z.object({
    chat: ideaChatSummarySchema,
    messages: z.array(ideaChatMessageSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type IdeaChatDetailResponse = z.infer<typeof ideaChatDetailResponseSchema>;

export const ideaChatCreateInputSchema = z.object({
  title: z.string().trim().max(120).optional(),
});

export const ideaChatMessageInputSchema = z.object({
  content: z
    .string()
    .trim()
    .min(1, { error: 'Escreva a mensagem.' })
    .max(4000, { error: 'No máximo 4.000 caracteres.' }),
});

export const ideaChatUpdateInputSchema = z.object({
  title: z.string().trim().min(1).max(120).optional(),
  archived: z.boolean().optional(),
});

export const ideaSaveInputSchema = z.object({
  messageId: z.uuid(),
  index: z.number().int().min(0).max(19),
  status: z.enum(['IDEA', 'DRAFT']).default('IDEA'),
});

export const ideaChatActionResponseSchema = z.object({
  data: z.object({ message: z.string(), postId: z.uuid().nullable().optional() }),
  meta: controlCenterMetaSchema,
});

export const connectorInfoResponseSchema = z.object({
  data: z.object({
    mcpUrl: z.string(),
    grants: z.array(
      z.object({
        id: z.uuid(),
        clientName: z.string(),
        staffName: z.string().nullable(),
        isMine: z.boolean(),
        createdAt: z.iso.datetime(),
        lastUsedAt: z.iso.datetime().nullable(),
      }),
    ),
  }),
  meta: controlCenterMetaSchema,
});
export type ConnectorInfoResponse = z.infer<typeof connectorInfoResponseSchema>;

export const connectorConsentInfoSchema = z.object({
  data: z.object({
    clientName: z.string(),
    redirectHost: z.string(),
    scope: z.literal('marketing'),
    expiresAt: z.iso.datetime(),
  }),
  meta: controlCenterMetaSchema,
});
export type ConnectorConsentInfo = z.infer<typeof connectorConsentInfoSchema>;

export const connectorConsentInputSchema = z.object({
  request: z.string().regex(/^[A-Za-z0-9_-]{32,64}$/),
  approve: z.boolean(),
});

export const connectorConsentResponseSchema = z.object({
  data: z.object({ redirectUrl: z.url() }),
  meta: controlCenterMetaSchema,
});
