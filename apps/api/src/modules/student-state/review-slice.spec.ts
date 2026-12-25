import { describe, expect, it } from 'vitest';

import { reviewSlice, type StoredReview } from './review-slice';

const TIMEZONE = 'America/Sao_Paulo';

const review = (over: Partial<StoredReview['record']> = {}): StoredReview => ({
  weekStart: '2026-12-14',
  status: 'ATTENTION',
  createdAt: new Date('2026-12-20T22:01:00Z'),
  record: {
    status: 'ATTENTION',
    summary: 'Duas semanas com metade das sessões.',
    hypotheses: [],
    interventions: [
      { actionType: 'ADJUST_WEEKLY_VOLUME', rationale: 'Aliviar a semana.', executed: true },
      { actionType: 'ASK_STUDENT', rationale: 'Entender a rotina.', executed: true },
    ],
    analyses: {
      recovery: null,
      habits: {
        status: 'ATTENTION',
        findings: [{ kind: 'slots', statement: 'Pode ser o horário.', basedOn: ['adherence'] }],
        strengths: ['Registrou a alimentação.'],
        focus: 'Uma sessão curta na terça.',
      },
    },
    toTell: ['Qual horário cabe melhor?'],
    ...over,
  },
});

describe('leitura da semana entregue aos especialistas', () => {
  it('no dia da revisão leva o que mudou e o que falta perguntar', () => {
    expect(reviewSlice(review(), '2026-12-20', TIMEZONE)).toEqual({
      weekStart: '2026-12-14',
      status: 'ATTENTION',
      summary: 'Duas semanas com metade das sessões.',
      recovery: null,
      habits: {
        status: 'ATTENTION',
        readings: ['Pode ser o horário.'],
        strengths: ['Registrou a alimentação.'],
        focus: 'Uma sessão curta na terça.',
      },
      adjustments: [{ actionType: 'ADJUST_WEEKLY_VOLUME', rationale: 'Aliviar a semana.' }],
      toTell: ['Qual horário cabe melhor?'],
    });
  });

  it('nos dias seguintes a pergunta não volta e o que não foi aplicado não aparece', () => {
    const old = review({
      interventions: [{ actionType: 'ADJUST_ENERGY_TARGET', rationale: 'Peso parado.' }],
      analyses: undefined,
    });
    expect(reviewSlice(old, '2026-12-21', TIMEZONE)).toMatchObject({
      adjustments: [],
      toTell: [],
      habits: null,
    });
    expect(reviewSlice(review({ toTell: undefined }), '2026-12-20', TIMEZONE).toTell).toEqual([]);
  });
});
