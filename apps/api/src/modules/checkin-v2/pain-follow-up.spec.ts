import { describe, expect, it, vi } from 'vitest';

import { composeQuestions, validateAnswers } from './questions';
import {
  followedUpPayload,
  painLevelKey,
  painLevelOf,
  painLevelQuestion,
  PainFollowUp,
  previousIntensity,
  regionLabel,
  regionPhrase,
  trendOf,
} from './pain-follow-up';

const knee = {
  summary: 'Dor 7/10; tendência IMPROVING; piora com: leg press e hack',
  region: 'KNEE',
  movementTags: ['KNEE'],
};

describe('pergunta de acompanhamento da dor', () => {
  it('pergunta pela região registrada, logo depois das perguntas de segurança', () => {
    const questions = composeQuestions({
      adherenceRate: 0.9,
      lowAdherenceRate: 0.6,
      strengthSessionsLastWeek: 0,
      rpeAbovePlanned: 0,
      foodLogDaysLast7: 6,
      hasNutritionPlan: true,
      daysSinceWeight: 3,
      painRegions: [{ region: 'KNEE', phrase: regionPhrase('KNEE') }],
    });
    expect(questions.slice(0, 3).map((q) => q.key)).toEqual([
      'pain',
      'pain_where',
      'pain_level_knee',
    ]);
    expect(questions[2]?.prompt).toBe(
      'Como ficou a dor no joelho durante e depois dos treinos desta semana?',
    );
    expect(() =>
      validateAnswers(questions.slice(2, 3), { pain_level_knee: 'Sem dor' }),
    ).not.toThrow();
  });

  it('região desconhecida usa texto genérico', () => {
    expect(regionPhrase('OTHER')).toBe('na região da dor');
    expect(regionLabel('OTHER')).toBe('região da dor');
    expect(regionLabel('nada')).toBe('região da dor');
    expect(regionLabel('KNEE')).toBe('joelho');
    expect(painLevelQuestion({ region: 'OTHER', phrase: 'na região da dor' }).key).toBe(
      'pain_level_other',
    );
  });

  it('lê a resposta como intensidade', () => {
    expect(painLevelOf({ [painLevelKey('KNEE')]: 'Leve (1 a 3 de 10)' }, 'KNEE')).toBe(2);
    expect(painLevelOf({ [painLevelKey('KNEE')]: 'outra coisa' }, 'KNEE')).toBeNull();
    expect(painLevelOf({}, 'KNEE')).toBeNull();
  });
});

describe('registro da dor atualizado pelo acompanhamento', () => {
  it('compara com a última leitura e reescreve a intensidade e a tendência', () => {
    expect(previousIntensity(knee)).toBe(7);
    expect(previousIntensity({ summary: 'dor no joelho' })).toBeNull();
    expect(previousIntensity({ ...knee, followUp: { intensity: 2, on: '2026-12-01' } })).toBe(2);
    expect(trendOf(null, 3)).toBe('STABLE');
    expect(trendOf(5, 5)).toBe('STABLE');
    expect(trendOf(7, 2)).toBe('IMPROVING');
    expect(trendOf(2, 5)).toBe('WORSENING');

    const updated = followedUpPayload(knee, 2, '2026-12-14');
    expect(updated.summary).toBe('Dor 2/10; tendência IMPROVING; piora com: leg press e hack');
    expect(updated.followUp).toEqual({ intensity: 2, on: '2026-12-14' });
    expect(updated.movementTags).toEqual(['KNEE']);

    expect(followedUpPayload({ summary: 'dor no joelho' }, 5, '2026-12-14').summary).toBe(
      'Dor 5/10; dor no joelho',
    );
  });

  it('atualiza só a região respondida e avisa a dor forte', async () => {
    const rows = [
      { id: 'r1', payload: Buffer.from(JSON.stringify(knee)) },
      { id: 'r2', payload: Buffer.from(JSON.stringify({ ...knee, region: 'SHOULDER' })) },
      { id: 'r3', payload: Buffer.from(JSON.stringify({ summary: 'sem região' })) },
      { id: 'r4', payload: Buffer.from(JSON.stringify({ summary: '' })) },
    ];
    const updates: { id?: string; payload: string }[] = [];
    const tx = {
      select: () => ({ from: () => ({ where: () => Promise.resolve(rows) }) }),
      update: () => ({
        set: (values: { payload: Buffer }) => ({
          where: () => {
            updates.push({ payload: values.payload.toString() });
            return Promise.resolve();
          },
        }),
      }),
    };
    const cipher = {
      decryptHealth: vi.fn(async (value: Buffer) => value.toString()),
      encryptHealth: vi.fn(async (value: string) => Buffer.from(value)),
    };
    const followUp = new PainFollowUp(cipher as never);

    expect(await followUp.regions(tx as never, 'u')).toEqual([
      { region: 'KNEE', phrase: 'no joelho' },
      { region: 'SHOULDER', phrase: 'no ombro' },
    ]);

    const strong = await followUp.apply(
      tx as never,
      'u',
      { pain_level_knee: 'Forte (7 a 10 de 10)', pain_level_shoulder: 'Sem dor' },
      '2026-12-14',
    );
    expect(strong).toEqual(['joelho']);
    expect(updates.map((u) => JSON.parse(u.payload).followUp.intensity)).toEqual([8, 0]);

    updates.length = 0;
    expect(await followUp.apply(tx as never, 'u', {}, '2026-12-14')).toEqual([]);
    expect(updates).toEqual([]);
  });
});
