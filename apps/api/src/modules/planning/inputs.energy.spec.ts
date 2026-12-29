import { describe, expect, it } from 'vitest';

import { exampleParameters, methodologyDomainSpec } from '@movivo/shared';

import { HIBRIDO_COM_LUTA, view } from './cases/personas';
import { nutritionInputOf } from './inputs';

const PARAMS = exampleParameters(methodologyDomainSpec('NUTRITION'));

const inputFor = (learnedKcal: number) => {
  const input = nutritionInputOf(view(HIBRIDO_COM_LUTA), PARAMS, {
    strategy: 'MAINTENANCE',
    week: { sessions: [] },
    enduranceFocus: false,
    learnedKcal,
  });
  if (!input) throw new Error('faltam dados na persona');
  return input;
};

describe('ajuste de energia aprendido no acompanhamento', () => {
  it('a dieta refeita parte do gasto corrigido nos dois tipos de dia', () => {
    const base = inputFor(0);
    const learned = inputFor(-150);
    expect(learned.energyAdjustmentKcal).toBe(-150);
    for (const day of ['trainingDay', 'restDay'] as const) {
      expect(learned.bounds[day].expenditureKcal).toBe(base.bounds[day].expenditureKcal - 150);
      expect(learned.bounds[day].energyKcal.max).toBeLessThan(base.bounds[day].energyKcal.max);
    }
  });

  it('um ajuste acumulado grande demais fica limitado', () => {
    const { energyAdjustmentKcal, bounds } = inputFor(-5_000);
    expect(energyAdjustmentKcal).toBeGreaterThan(-600);
    expect(bounds.restDay.expenditureKcal).toBeGreaterThan(1_200);
  });
});
