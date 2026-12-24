import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../core/agents/agent-task';
import { dayReviewValidators, type DayReviewInput } from './meal-routine-tasks';

const ctx: ValidationContext = { state: {}, methodology: {} };
const run = async <I, O>(
  validators: ReadonlyArray<(i: I, o: O, c: ValidationContext) => unknown>,
  input: I,
  output: O,
) => (await Promise.all(validators.map((v) => v(input, output, ctx)))).flat() as unknown[];

describe('leitura do dia', () => {
  const input: DayReviewInput = {
    firstName: 'Ana',
    dayType: 'TRAINING',
    strategy: 'DEFICIT',
    targets: { energyMinKcal: 1_900, energyMaxKcal: 2_100, proteinG: 140, waterMl: 2_800 },
    consumed: { energyKcal: 1_950, proteinG: 118, carbsG: 200, fatG: 60 },
    waterMl: 1_500,
    meals: [{ label: 'Almoço', energyKcal: 700, proteinG: 50 }],
    missingMeals: [],
    closedBecause: 'ALL_LOGGED',
    last7DaysAverage: null,
  };

  it('aceita número dos dados e a diferença entre meta e consumo', async () => {
    expect(
      await run(dayReviewValidators, input, {
        note: 'Energia dentro da faixa e boa constância. Faltaram 22 g de proteína: adianta um iogurte no lanche amanhã.',
        pattern: 'LOW_PROTEIN',
      }),
    ).toEqual([]);
  });

  it('recusa número inventado', async () => {
    const found = await run(dayReviewValidators, input, {
      note: 'Você fechou o dia com 2.450 kcal, acima do esperado.',
      pattern: 'OVER_TARGET',
    });
    expect(JSON.stringify(found)).toContain('números fora dos dados');
  });
});
