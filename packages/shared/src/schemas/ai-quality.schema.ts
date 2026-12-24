import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';
import { marketingPeriodDaysSchema } from './marketing-analytics.schema';

export const CHAT_REPLY = 'CHAT_REPLY';

export const FIXED_CHAT_REPLY_KINDS = [
  'FIXED_ESCALATED',
  'FIXED_TECHNICAL',
  'FIXED_FALLBACK',
  'FIXED_FORBIDDEN_TOPIC',
] as const;
export const fixedChatReplySchema = z.enum(FIXED_CHAT_REPLY_KINDS);
export type FixedChatReply = z.infer<typeof fixedChatReplySchema>;

export const FIXED_CHAT_REPLY_LABELS: Readonly<Record<FixedChatReply, string>> = {
  FIXED_ESCALATED: 'Encaminhado para a equipe',
  FIXED_TECHNICAL: 'Falha ao montar a resposta',
  FIXED_FALLBACK: 'Aviso de que a resposta vem depois',
  FIXED_FORBIDDEN_TOPIC: 'Assunto fora do atendimento',
};

const count = z.number().int().nonnegative();
const score = z.number().nullable();
const weekStart = z.iso.date();

export const aiQualityScoreSchema = z.object({
  week: weekStart.nullable(),
  flow: z.string().nullable(),
  reviewed: count,
  judged: count,
  needsReview: count,
  accuracy: score,
  depth: score,
  clarity: score,
});
export type AiQualityScore = z.infer<typeof aiQualityScoreSchema>;

export const aiQualityWeekSchema = z.object({
  week: weekStart,
  replies: count,
  fixedReplies: count,
  calls: count,
  corrections: count,
  costBrl: z.number().nonnegative(),
  students: count,
});
export type AiQualityWeek = z.infer<typeof aiQualityWeekSchema>;

export const aiQualityTaskSchema = z.object({
  taskId: z.string(),
  calls: count,
  failed: count,
  corrections: count,
  p50Ms: score,
  p95Ms: score,
  costBrl: z.number().nonnegative(),
});
export type AiQualityTask = z.infer<typeof aiQualityTaskSchema>;

export const aiQualityResponseSchema = z.object({
  data: z.object({
    periodDays: marketingPeriodDaysSchema,
    chat: z.object({
      replies: count,
      fixed: z.array(z.object({ kind: fixedChatReplySchema, total: count })),
    }),
    cost: z.object({
      totalBrl: z.number().nonnegative(),
      students: count,
      averageBrl: score,
      medianBrl: score,
      p95Brl: score,
    }),
    scores: z.array(aiQualityScoreSchema),
    weeks: z.array(aiQualityWeekSchema),
    tasks: z.array(aiQualityTaskSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type AiQualityResponse = z.infer<typeof aiQualityResponseSchema>;
