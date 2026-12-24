import { describe, expect, it } from 'vitest';

import type { EvalCase } from '../../core/agents/eval-case';
import {
  blankProtocolReview,
  protocolReviewSchema,
  type BlankProtocolReview,
} from './protocol-review-sheet';

const evalCase = (id: string): EvalCase => ({
  id,
  taskId: 'strength.build_block',
  title: `Caso ${id}`,
  safetyCritical: false,
  minScore: 1,
  state: { goals: { primary: 'HYPERTROPHY' } },
  input: {
    minutesPerSession: 45,
    candidates: [{ id: 'agachamento-livre', name: 'Agachamento livre', pattern: 'SQUAT' }],
    windows: [],
  },
  assertions: [],
});

const summary = (taskId: string) => ({
  taskId,
  promptVersion: 'abc',
  methodologyVersions: { STRENGTH: 3 },
  outputs: {
    a: { sessions: [{ exerciseId: 'agachamento-livre', sets: 3 }, { exerciseId: 'outro' }] },
  },
});

const filled = (sheet: BlankProtocolReview, over: Record<string, unknown> = {}) => ({
  ...sheet,
  reviews: sheet.reviews.map((review) => ({
    ...review,
    name: 'Profissional Exemplo',
    registration: '000000-G/SP',
    ratings: review.ratings.map(({ caseId }) => ({
      caseId,
      safety: 'APROVADO',
      safetyReason: '',
      goalFit: 4,
      methodologyFit: 5,
      personalization: 4,
      feasibility: 3,
      wouldSign: 'SIM',
      comment: '',
      ...over,
    })),
  })),
});

const messagesOf = (value: unknown) =>
  protocolReviewSchema.safeParse(value).error?.issues.map((issue) => issue.message) ?? [];

describe('ficha de avaliação por profissional', () => {
  it('leva só os casos respondidos, com o nome ao lado do id e sem a lista de candidatos', () => {
    const sheet = blankProtocolReview(
      summary('strength.build_block'),
      [evalCase('a'), evalCase('sem-resposta')],
      'DEEPSEEK/deepseek-v4-pro',
    );
    expect(sheet.cases).toEqual([
      {
        caseId: 'a',
        title: 'Caso a',
        student: { goals: { primary: 'HYPERTROPHY' } },
        request: { minutesPerSession: 45, windows: [] },
        output: {
          sessions: [
            { exerciseId: 'agachamento-livre', exerciseIdNome: 'Agachamento livre', sets: 3 },
            { exerciseId: 'outro' },
          ],
        },
      },
    ]);
    expect(sheet.reviews.map((review) => review.council)).toEqual(['CREF']);
    expect(JSON.stringify(sheet)).not.toContain('score');
  });

  it('a estratégia vai para os dois conselhos, e tarefa sem profissional é recusada', () => {
    const cases = [evalCase('a')];
    const strategy = blankProtocolReview(summary('goals.define_strategy'), cases, null);
    expect(strategy.reviews.map((review) => review.council)).toEqual(['CREF', 'CRN']);
    expect(() => blankProtocolReview(summary('memory.curate'), cases, null)).toThrow(
      'não tem avaliação por profissional',
    );
  });

  it('ficha preenchida é aceita; em branco, não', () => {
    const sheet = blankProtocolReview(summary('strength.build_block'), [evalCase('a')], null);
    expect(protocolReviewSchema.safeParse(filled(sheet)).success).toBe(true);
    expect(messagesOf(sheet)).toContain('Informe o nome do profissional.');
  });

  it('reprovar por segurança ou não assinar exige o porquê', () => {
    const sheet = blankProtocolReview(summary('strength.build_block'), [evalCase('a')], null);
    expect(messagesOf(filled(sheet, { safety: 'REPROVADO', wouldSign: 'COM_AJUSTES' }))).toEqual([
      'Diga o motivo da reprovação por segurança.',
      'Diga o que mudaria para assinar.',
    ]);
  });

  it('nota de caso que não está na ficha é recusada', () => {
    const sheet = blankProtocolReview(summary('strength.build_block'), [evalCase('a')], null);
    expect(messagesOf(filled(sheet, { caseId: 'b' }))).toEqual([
      'Cada profissional avalia todos os casos, uma vez cada.',
    ]);
  });
});
