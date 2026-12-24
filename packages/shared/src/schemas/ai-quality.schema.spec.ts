import { describe, expect, it } from 'vitest';

import {
  aiQualityResponseSchema,
  FIXED_CHAT_REPLY_KINDS,
  FIXED_CHAT_REPLY_LABELS,
} from './ai-quality.schema';

const empty = {
  data: {
    periodDays: 30,
    chat: { replies: 0, fixed: [] },
    cost: { totalBrl: 0, students: 0, averageBrl: null, medianBrl: null, p95Brl: null },
    scores: [],
    weeks: [],
    tasks: [],
  },
  meta: {
    generatedAt: '2026-12-21T15:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    dataQuality: [],
  },
};

const withFixed = (kind: string) => ({
  ...empty,
  data: { ...empty.data, chat: { replies: 3, fixed: [{ kind, total: 1 }] } },
});

describe('aiQualityResponseSchema', () => {
  it('aceita o período sem nenhum dado, com as médias vazias', () => {
    expect(aiQualityResponseSchema.parse(empty)).toEqual(empty);
  });

  it('só aceita os períodos da tela', () => {
    const other = { ...empty, data: { ...empty.data, periodDays: 45 } };
    expect(aiQualityResponseSchema.safeParse(other).success).toBe(false);
  });

  it('aceita e nomeia cada motivo de texto fixo, e recusa a resposta comum como motivo', () => {
    for (const kind of FIXED_CHAT_REPLY_KINDS) {
      expect(aiQualityResponseSchema.safeParse(withFixed(kind)).success).toBe(true);
      expect(FIXED_CHAT_REPLY_LABELS[kind]).not.toBe('');
    }
    expect(aiQualityResponseSchema.safeParse(withFixed('CHAT_REPLY')).success).toBe(false);
  });
});
