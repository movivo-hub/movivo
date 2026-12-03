import { z } from 'zod';

import { ForbiddenTopicStatus } from '../enums/forbidden-topic-status';
import { controlCenterMetaSchema } from './control-center.schema';

export const FORBIDDEN_TOPIC_LABEL_PATTERN = /^[A-Za-zÀ-ú0-9 ,.'()-]{3,40}$/;

export const FORBIDDEN_TOPIC_PHRASE_PATTERN = /^[A-Za-zÀ-ú0-9 -]{4,60}$/;

export const MAX_ACTIVE_FORBIDDEN_TOPICS = 12;
export const MAX_PHRASES_PER_FORBIDDEN_TOPIC = 20;
export const MAX_FORBIDDEN_TOPIC_PHRASES_TOTAL = 300;

export const FORBIDDEN_TOPIC_TERM_DENYLIST: readonly string[] = [
  'treino',
  'exercicio',
  'serie',
  'repeticao',
  'carga',
  'dor',
  'peso',
  'agachamento',
  'musculo',
];

export const forbiddenTopicCandidateSchema = z.object({
  topicKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'chave inválida (kebab-case)')
    .max(60),
  label: z.string().trim().regex(FORBIDDEN_TOPIC_LABEL_PATTERN, 'rótulo inválido (3-40)'),
  phrases: z
    .array(z.string().trim().regex(FORBIDDEN_TOPIC_PHRASE_PATTERN, 'termo inválido'))
    .min(1)
    .max(MAX_PHRASES_PER_FORBIDDEN_TOPIC)
    .refine(
      (phrases) =>
        new Set(phrases.map((phrase) => phrase.toLocaleLowerCase('pt-BR'))).size === phrases.length,
      'termos duplicados',
    ),
});
export type ForbiddenTopicCandidate = z.infer<typeof forbiddenTopicCandidateSchema>;

export const createForbiddenTopicSchema = forbiddenTopicCandidateSchema.extend({
  changeNote: z.string().trim().min(5).max(500),
});
export type CreateForbiddenTopicInput = z.infer<typeof createForbiddenTopicSchema>;

export const forbiddenTopicActionSchema = z.object({
  topicKey: z
    .string()
    .trim()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
    .max(60),
  note: z.string().trim().min(5).max(500),
});
export type ForbiddenTopicActionInput = z.infer<typeof forbiddenTopicActionSchema>;

export const forbiddenTopicNoteSchema = z.object({ note: z.string().trim().min(5).max(500) });

export const forbiddenTopicVersionSchema = forbiddenTopicCandidateSchema.extend({
  id: z.uuid(),
  version: z.int().positive(),
  status: z.enum(
    Object.values(ForbiddenTopicStatus) as [ForbiddenTopicStatus, ...ForbiddenTopicStatus[]],
  ),
  action: z.literal('BLOCK'),
  changeNote: z.string(),
  createdBy: z.string().nullable(),
  approvedBy: z.string().nullable(),
  createdAt: z.iso.datetime(),
  current: z.boolean(),
});
export type ForbiddenTopicVersion = z.infer<typeof forbiddenTopicVersionSchema>;

export const forbiddenTopicsResponseSchema = z.object({
  data: z.object({
    versions: z.array(forbiddenTopicVersionSchema),
    activeLabels: z.array(z.string()),
    limits: z.object({
      maxActiveTopics: z.int().positive(),
      maxPhrasesPerTopic: z.int().positive(),
      maxPhrasesTotal: z.int().positive(),
    }),
  }),
  meta: controlCenterMetaSchema,
});
export type ForbiddenTopicsResponse = z.infer<typeof forbiddenTopicsResponseSchema>;
