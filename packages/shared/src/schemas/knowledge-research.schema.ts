import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const knowledgeSuggestionStatusSchema = z.enum(['PENDING', 'APPROVED', 'REJECTED']);
export const knowledgeGapDomainSchema = z.enum(['TRAINING', 'NUTRITION']);

export const knowledgeSuggestionSchema = z.object({
  id: z.uuid(),
  title: z.string(),
  authors: z.string(),
  journal: z.string(),
  year: z.int().nullable(),
  publicationType: z.string(),
  url: z.string(),
  summary: z.string(),
  keyPoints: z.array(z.string()),
  status: knowledgeSuggestionStatusSchema,
  gap: z.string().nullable(),
  reviewer: z.string().nullable(),
  reviewNote: z.string().nullable(),
  reviewedAt: z.iso.datetime().nullable(),
  createdAt: z.iso.datetime(),
});
export type KnowledgeSuggestion = z.infer<typeof knowledgeSuggestionSchema>;

export const knowledgeGapSchema = z.object({
  id: z.uuid(),
  query: z.string(),
  concern: z.string(),
  domain: knowledgeGapDomainSchema,
  origin: z.enum(['PROTOCOL', 'STAFF']),
  status: z.enum(['OPEN', 'RESEARCHED']),
  occurrences: z.int().positive(),
  lastSeenAt: z.iso.datetime(),
  researchedAt: z.iso.datetime().nullable(),
});
export type KnowledgeGap = z.infer<typeof knowledgeGapSchema>;

export const knowledgeResearchResponseSchema = z.object({
  data: z.object({
    suggestions: z.array(knowledgeSuggestionSchema),
    gaps: z.array(knowledgeGapSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type KnowledgeResearchResponse = z.infer<typeof knowledgeResearchResponseSchema>;

export const reviewKnowledgeSuggestionSchema = z.object({
  suggestionId: z.uuid(),
  decision: z.enum(['APPROVED', 'REJECTED']),
  note: z.string().trim().max(500).optional(),
});
export type ReviewKnowledgeSuggestionInput = z.infer<typeof reviewKnowledgeSuggestionSchema>;

export const researchKnowledgeTopicSchema = z.object({
  topic: z.string().trim().min(8).max(200),
  domain: knowledgeGapDomainSchema,
});
export type ResearchKnowledgeTopicInput = z.infer<typeof researchKnowledgeTopicSchema>;
