import { describe, expect, it } from 'vitest';

import { exampleParameters, methodologyDomainSpec } from '@movivo/shared';

import { HIBRIDO_COM_LUTA, view, type Persona } from './cases/personas';
import { nutritionInputOf } from './inputs';
import { budgetBelowRealistic } from './tasks/nutrition';

const PARAMS = exampleParameters(methodologyDomainSpec('NUTRITION'));

const withBudget = (foodBudgetMonthlyBrl: number | null): Persona => {
  const identity = HIBRIDO_COM_LUTA.slices.identity as Record<string, unknown>;
  const lifeContext = identity.lifeContext as Record<string, unknown>;
  return {
    ...HIBRIDO_COM_LUTA,
    slices: {
      ...HIBRIDO_COM_LUTA.slices,
      identity: { ...identity, lifeContext: { ...lifeContext, foodBudgetMonthlyBrl } },
    },
  };
};

const inputFor = (budget: number | null) =>
  nutritionInputOf(view(withBudget(budget)), PARAMS, {
    strategy: 'MAINTENANCE',
    week: { sessions: [] },
    enduranceFocus: false,
    learnedKcal: 0,
  });

describe('orçamento de alimentação fora da realidade', () => {
  it('R$ 100 por mês pede o cardápio mais econômico em vez de travar o plano', () => {
    const input = inputFor(100);
    expect(input?.dailyBudgetBrl).toBe(3.33);
    expect(input?.cheapestMenu).toBe(true);
  });

  it('orçamento realista segue a regra de caber no valor informado', () => {
    const input = inputFor(1_500);
    expect(input?.dailyBudgetBrl).toBe(50);
    expect(input?.cheapestMenu).toBe(false);
  });

  it('sem orçamento informado não há modo econômico', () => {
    const input = inputFor(null);
    expect(input?.dailyBudgetBrl).toBeNull();
    expect(input?.cheapestMenu).toBe(false);
  });

  it('o piso realista acompanha a energia do maior dia do plano', () => {
    const day = (max: number) => ({
      energyKcal: { min: max - 200, max },
      proteinG: { min: 120, max: null },
      fatMinG: 60,
      fiberMinG: 25,
      waterMinMl: 2_500,
      expenditureKcal: max,
    });
    const bounds = { trainingDay: day(3_000), restDay: day(2_600) };
    expect(budgetBelowRealistic(20.9, bounds)).toBe(true);
    expect(budgetBelowRealistic(21, bounds)).toBe(false);
    expect(budgetBelowRealistic(null, bounds)).toBe(false);
  });
});
