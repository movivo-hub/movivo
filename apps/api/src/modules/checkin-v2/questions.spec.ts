import { describe, expect, it } from 'vitest';

import {
  AnswerError,
  changeRequestOf,
  composeQuestions,
  foodWeekOf,
  stressOf,
  validateAnswers,
  type CheckInSignals,
} from './questions';

const CALM: CheckInSignals = {
  adherenceRate: 0.9,
  lowAdherenceRate: 0.6,
  strengthSessionsLastWeek: 0,
  rpeAbovePlanned: 0,
  foodLogDaysLast7: 6,
  hasNutritionPlan: true,
  daysSinceWeight: 3,
};
const keys = (signals: CheckInSignals) => composeQuestions(signals).map((q) => q.key);

describe('pedido de mudança no check-in', () => {
  const questions = composeQuestions(CALM);
  const asked = (help_with: string) => changeRequestOf(questions, { help_with })?.text ?? null;

  it('o que o aluno pede segue com as palavras dele', () => {
    for (const request of [
      'Quero treinar 4 dias',
      'mudar tudo',
      'não gostei do café da manhã, dá pra trocar?',
      'Não está bom',
      'está tudo certo, só queria mais glúteo',
    ]) {
      expect(asked(` ${request} `)).toBe(request);
    }
  });

  it('resposta de quem não quer mudar nada não vira pedido', () => {
    for (const answer of [
      '',
      'não',
      'Nada',
      'Por enquanto não!',
      'Não precisa mudar nada',
      'sem alterações',
      'Não, está ótimo assim. Obrigada',
      'tudo certo, pode continuar assim',
    ]) {
      expect(asked(answer)).toBeNull();
    }
  });

  it('sem a pergunta ou sem texto, não há pedido', () => {
    expect(changeRequestOf([], { help_with: 'Quero mudar' })).toBeNull();
    expect(changeRequestOf(questions, { help_with: true })).toBeNull();
  });
});

describe('composeQuestions', () => {
  it('semana normal: o núcleo de acompanhamento, com a de segurança primeiro e o texto livre por último', () => {
    expect(keys(CALM)).toEqual([
      'pain',
      'pain_where',
      'weight_kg',
      'energy',
      'sleep',
      'calm',
      'motivation',
      'food_week',
      'next_week',
      'win',
      'help_with',
    ]);
  });

  it('o peso é pedido todo domingo, mesmo que o aluno tenha se pesado há poucos dias', () => {
    expect(keys({ ...CALM, daysSinceWeight: 1 })).toContain('weight_kg');
    expect(keys({ ...CALM, daysSinceWeight: null })).toContain('weight_kg');
  });

  it('o peso sobrevive ao corte quando a semana traz muitas perguntas', () => {
    const crowded = composeQuestions({
      adherenceRate: 0.1,
      lowAdherenceRate: 0.6,
      strengthSessionsLastWeek: 3,
      rpeAbovePlanned: -2,
      foodLogDaysLast7: 0,
      hasNutritionPlan: true,
      daysSinceWeight: 7,
    });
    expect(crowded.map((q) => q.key)).toContain('weight_kg');
  });

  it('queda de adesão traz a pergunta de barreira', () => {
    expect(keys({ ...CALM, adherenceRate: 0.3 })).toContain('barrier');
  });

  it('esforço fora do padrão, pouca alimentação e peso antigo trazem as perguntas próprias', () => {
    const found = keys({
      ...CALM,
      rpeAbovePlanned: 2,
      foodLogDaysLast7: 1,
      daysSinceWeight: null,
      strengthSessionsLastWeek: 2,
    });
    expect(found).toEqual(
      expect.arrayContaining(['intensity_feel', 'food_difficulty', 'soreness']),
    );
  });

  it('nunca passa do teto e a pergunta de segurança sobrevive ao corte', () => {
    const all = composeQuestions({
      adherenceRate: 0.1,
      lowAdherenceRate: 0.6,
      strengthSessionsLastWeek: 3,
      rpeAbovePlanned: -2,
      foodLogDaysLast7: 0,
      hasNutritionPlan: true,
      daysSinceWeight: 30,
    });
    expect(all.length).toBeLessThanOrEqual(12);
    expect(all[0]?.key).toBe('pain');
  });
});

describe('validateAnswers', () => {
  const questions = composeQuestions({ ...CALM, adherenceRate: 0.3, daysSinceWeight: null });
  const base = {
    pain: false,
    energy: 4,
    sleep: 3,
    calm: 4,
    motivation: 4,
    next_week: 'Semana normal',
    food_week: 'Segui na maioria dos dias, com algumas escapadas',
    barrier: 'Cansaço',
  };

  it('aceita respostas coerentes (peso e textos são opcionais)', () => {
    expect(() => validateAnswers(questions, base)).not.toThrow();
    expect(() =>
      validateAnswers(questions, { ...base, win: 'Fechei a semana toda', help_with: '' }),
    ).not.toThrow();
  });

  it('a pergunta de acompanhamento só vale quando a anterior pede', () => {
    expect(() => validateAnswers(questions, { ...base, pain_where: 'Joelho' })).toThrow(
      /só se responde/,
    );
    expect(() => validateAnswers(questions, { ...base, pain: true })).toThrow(/pain_where/);
    expect(() =>
      validateAnswers(questions, { ...base, pain: true, pain_where: 'Joelho' }),
    ).not.toThrow();
  });

  it('recusa faltante, fora da faixa, opção inventada e pergunta desconhecida', () => {
    expect(() => validateAnswers(questions, { pain: false, energy: 4 })).toThrow(AnswerError);
    expect(() => validateAnswers(questions, { ...base, energy: 9 })).toThrow(/1 a 5/);
    expect(() => validateAnswers(questions, { ...base, barrier: 'Marte' })).toThrow(/opções/);
    expect(() => validateAnswers(questions, { ...base, x: 1 })).toThrow(/desconhecida/);
    expect(() => validateAnswers(questions, { ...base, weight_kg: 5 })).toThrow(/plausível/);
  });
});

describe('textos e escalas do check-in semanal', () => {
  const byKey = (signals: CheckInSignals) =>
    new Map(composeQuestions(signals).map((q) => [q.key, q]));

  it('estresse vai de muito estressado a tranquilo e motivação de pouco a muito', () => {
    const questions = byKey(CALM);
    expect(questions.get('calm')?.prompt).toMatch(/\(1 = muito estressado, 5 = tranquilo\)$/);
    expect(questions.get('motivation')?.prompt).toBe(
      'Como está a sua disposição e motivação? (1 = pouco motivado, 5 = muito motivado)',
    );
    expect(questions.has('stress')).toBe(false);
  });

  it('conquista e pedido de alteração com o texto novo; sem dieta, só fala de treino', () => {
    const questions = byKey(CALM);
    expect(questions.get('win')?.prompt).toBe(
      'Durante esta semana, teve alguma conquista da qual você se orgulha? (opcional)',
    );
    expect(questions.get('help_with')?.prompt).toBe(
      'Para a próxima semana, você gostaria que fizéssemos alguma alteração no seu protocolo de treino ou dieta? (opcional)',
    );
    expect(byKey({ ...CALM, hasNutritionPlan: false }).get('help_with')?.prompt).toMatch(
      /protocolo de treino\? \(opcional\)$/,
    );
  });

  it('a alimentação da semana oferece as quatro opções novas', () => {
    expect(byKey(CALM).get('food_week')?.options).toEqual([
      'Segui o plano em quase todas as refeições',
      'Segui na maioria dos dias, com algumas escapadas',
      'Consegui seguir só em alguns dias',
      'Nesta semana não consegui seguir',
    ]);
  });

  it('a escala de tranquilidade volta para estresse (5 = muito estressado); check-in antigo segue igual', () => {
    expect(stressOf({ calm: 1 })).toBe(5);
    expect(stressOf({ calm: 5 })).toBe(1);
    expect(stressOf({ stress: 4 })).toBe(4);
    expect(stressOf({})).toBeNull();
  });

  it('a alimentação vira a classificação do diário, nas opções novas e nas antigas', () => {
    expect(foodWeekOf({ food_week: 'Segui o plano em quase todas as refeições' })).toBe('ON_TRACK');
    expect(foodWeekOf({ food_week: 'Consegui seguir só em alguns dias' })).toBe('PARTIAL');
    expect(foodWeekOf({ food_week: 'Nesta semana não consegui seguir' })).toBe('OFF');
    expect(foodWeekOf({ food_week: 'Segui pouco' })).toBe('PARTIAL');
    expect(foodWeekOf({ food_week: 'Outra coisa' })).toBeNull();
  });
});
