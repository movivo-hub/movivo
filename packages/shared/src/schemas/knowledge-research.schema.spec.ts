import { describe, expect, it } from 'vitest';

import {
  knowledgeResearchResponseSchema,
  researchKnowledgeTopicSchema,
  reviewKnowledgeSuggestionSchema,
} from './knowledge-research.schema';

describe('contratos da pesquisa de evidências', () => {
  it('aceita a listagem do painel', () => {
    const parsed = knowledgeResearchResponseSchema.safeParse({
      data: {
        suggestions: [
          {
            id: '11111111-1111-4111-8111-111111111111',
            title: 'Exercício na dor patelofemoral',
            authors: 'Silva A',
            journal: 'BJSM',
            year: 2024,
            publicationType: 'Systematic Review',
            url: 'https://pubmed.ncbi.nlm.nih.gov/1/',
            summary: 'Resumo.',
            keyPoints: ['Ponto'],
            status: 'PENDING',
            gap: null,
            reviewer: null,
            reviewNote: null,
            reviewedAt: null,
            createdAt: '2026-12-14T12:00:00.000Z',
          },
        ],
        gaps: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            query: 'dor patelofemoral',
            concern: 'Acha que não pode agachar',
            domain: 'TRAINING',
            origin: 'PROTOCOL',
            status: 'OPEN',
            occurrences: 1,
            lastSeenAt: '2026-12-14T12:00:00.000Z',
            researchedAt: null,
          },
        ],
      },
      meta: {
        generatedAt: '2026-12-14T12:00:00.000Z',
        timezone: 'America/Sao_Paulo',
        dataQuality: [],
      },
    });
    expect(parsed.success).toBe(true);
  });

  it('valida o pedido de tema e a decisão', () => {
    expect(
      researchKnowledgeTopicSchema.safeParse({ topic: 'curto', domain: 'TRAINING' }).success,
    ).toBe(false);
    expect(
      reviewKnowledgeSuggestionSchema.safeParse({
        suggestionId: '11111111-1111-4111-8111-111111111111',
        decision: 'REJECTED',
        note: 'População diferente',
      }).success,
    ).toBe(true);
  });
});
