import { describe, expect, it } from 'vitest';

import type { ValidationContext, Violation } from '../../core/agents/agent-task';
import { isBlocking } from '../../core/agents/agent-task';
import {
  dayReviewTask,
  dayReviewValidators,
  withoutGreeting,
  type DayReviewInput,
  type DayReviewOutput,
} from './meal-routine-tasks';

const ctx: ValidationContext = { state: {}, methodology: {} };
const run = async (input: DayReviewInput, output: DayReviewOutput): Promise<Violation[]> =>
  (await Promise.all(dayReviewValidators.map((v) => v(input, output, ctx)))).flat();

describe('leitura do dia', () => {
  const input: DayReviewInput = {
    firstName: 'Ana',
    dayType: 'TRAINING',
    strategy: 'DEFICIT',
    targets: {
      energyMinKcal: 1_900,
      energyMaxKcal: 2_100,
      proteinG: 140,
      fiberG: 28,
      waterMl: 2_800,
    },
    consumed: { energyKcal: 1_950, proteinG: 118, carbsG: 200, fatG: 60, fiberG: 22 },
    waterMl: 1_500,
    meals: [{ label: 'Almoço', energyKcal: 700, proteinG: 50, foods: ['Arroz', 'Frango'] }],
    missingMeals: [],
    signals: [{ kind: 'PROTEIN_LOW' }],
    last7DaysAverage: null,
  };

  it('aceita número dos dados e a diferença entre meta e consumo', async () => {
    expect(
      await run(input, {
        note: 'Energia dentro da faixa e boa constância. Faltaram 22 g de proteína: adianta um iogurte no lanche amanhã.',
      }),
    ).toEqual([]);
  });

  it('recusa número inventado', async () => {
    const found = await run(input, {
      note: 'Você fechou o dia com 2.450 kcal, acima do esperado.',
    });
    expect(JSON.stringify(found)).toContain('números fora dos dados');
  });

  it('proteína muito acima da meta não é elogio (achado de 2026-12-19)', async () => {
    const above: DayReviewInput = {
      ...input,
      consumed: { ...input.consumed, proteinG: 210 },
      signals: [{ kind: 'PROTEIN_ABOVE' }],
    };
    const note = 'Sua proteína hoje foi excelente, 210 g, bem acima da meta de 140 g.';
    const found = await run(above, { note });
    expect(found.map((v) => v.message)).toEqual([
      'a proteína passou do que ajuda: não é elogio nem destaque',
    ]);
    expect(found.some(isBlocking)).toBe(false);
    expect(await run({ ...above, signals: [] }, { note })).toEqual([]);
    expect(
      await run(above, {
        note: 'O feijão e a salada do almoço foram bem. Amanhã, parte da carne do jantar pode virar legumes.',
      }),
    ).toEqual([]);
  });

  it('o fechamento da noite não começa com cumprimento', () => {
    expect(withoutGreeting('Bom dia, Ana! Sua energia ficou na faixa.')).toBe(
      'Sua energia ficou na faixa.',
    );
    expect(withoutGreeting('Oi, Ana, o almoço foi completo.')).toBe('O almoço foi completo.');
    expect(withoutGreeting('Boa constância hoje: almoço completo.')).toBe(
      'Boa constância hoje: almoço completo.',
    );
    expect(dayReviewTask.repair?.(input, { note: 'Boa noite! O feijão foi bem.' }, ctx)).toEqual({
      note: 'O feijão foi bem.',
    });
  });
});
