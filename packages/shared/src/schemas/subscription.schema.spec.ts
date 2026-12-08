import { describe, expect, it } from 'vitest';

import {
  SUBSCRIPTION_PLAN_IDS,
  SUBSCRIPTION_PLANS,
  SUBSCRIPTION_PRICING,
  discountedMonthlyCents,
  planPriceCents,
} from './subscription.schema';

describe('planPriceCents', () => {
  it('é a mensalidade do plano × meses, em centavos inteiros', () => {
    expect(planPriceCents(1, 9990)).toBe(9990);
    expect(planPriceCents(3, 9495)).toBe(28485);
    expect(planPriceCents(12, 8495)).toBe(101940);
  });
});

describe('discountedMonthlyCents', () => {
  it('aplica o desconto sobre a base e arredonda para cima, de 5 em 5 centavos', () => {
    expect(discountedMonthlyCents(5)).toBe(9495);
    expect(discountedMonthlyCents(10)).toBe(8995);
    expect(discountedMonthlyCents(15)).toBe(8495);
  });

  it('segue a regra dos exemplos: 73,86 vira 73,90 e 73,83 vira 73,85', () => {
    expect(discountedMonthlyCents(0, 7386)).toBe(7390);
    expect(discountedMonthlyCents(0, 7383)).toBe(7385);
  });

  it('valor já redondo não muda', () => {
    expect(discountedMonthlyCents(10, 10000)).toBe(9000);
    expect(discountedMonthlyCents(0, 7385)).toBe(7385);
  });
});

describe('SUBSCRIPTION_PLANS', () => {
  it('cobra R$ 99,90 / 94,95 / 89,95 / 84,95 por mês, total = mensal × meses', () => {
    const monthly = Object.fromEntries(
      SUBSCRIPTION_PLANS.map((plan) => [plan.id, plan.monthlyCents]),
    );
    expect(monthly).toEqual({ MONTHLY: 9990, QUARTERLY: 9495, SEMIANNUAL: 8995, ANNUAL: 8495 });
    const byId = Object.fromEntries(SUBSCRIPTION_PLANS.map((plan) => [plan.id, plan.priceCents]));
    expect(byId).toEqual({ MONTHLY: 9990, QUARTERLY: 28485, SEMIANNUAL: 53970, ANNUAL: 101940 });
    expect(SUBSCRIPTION_PLANS.map((plan) => plan.discountPercent)).toEqual([0, 5, 10, 15]);
  });

  it('nenhum valor tem centavos quebrados', () => {
    for (const plan of SUBSCRIPTION_PLANS) {
      expect(plan.monthlyCents % 5).toBe(0);
      expect(plan.priceCents % 5).toBe(0);
    }
  });

  it('mantém os identificadores e a ordem do contrato de checkout', () => {
    expect(SUBSCRIPTION_PLANS.map((plan) => plan.id)).toEqual([...SUBSCRIPTION_PLAN_IDS]);
  });

  it('marca exatamente um plano recomendado, o configurado', () => {
    const recommended = SUBSCRIPTION_PLANS.filter((plan) => plan.recommended);
    expect(recommended.map((plan) => plan.id)).toEqual([SUBSCRIPTION_PRICING.recommendedPlan]);
  });

  it('o desconto declarado é o desconto real sobre o mensal', () => {
    for (const plan of SUBSCRIPTION_PLANS) {
      const full = SUBSCRIPTION_PRICING.baseMonthlyCents * plan.months;
      expect(Math.round((1 - plan.priceCents / full) * 100)).toBe(plan.discountPercent);
    }
  });
});
