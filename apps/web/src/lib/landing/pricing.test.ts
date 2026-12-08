import { describe, expect, it } from 'vitest';

import { SUBSCRIPTION_PLANS } from '@movivo/shared';

import {
  LANDING_PLANS,
  OFFER_INCLUDES,
  anamnesisHref,
  billingCadence,
  buildLandingPlans,
  formatAmount,
  formatBRL,
  lowestDailyCents,
  lowestMonthlyCents,
} from './pricing';

const NBSP = String.fromCharCode(160);

describe('LANDING_PLANS', () => {
  it('um item por plano do catálogo, na mesma ordem e com os mesmos IDs', () => {
    expect(LANDING_PLANS.map((plan) => plan.id)).toEqual(SUBSCRIPTION_PLANS.map((plan) => plan.id));
  });

  it('mensal de 99,90 / 94,95 / 89,95 / 84,95, total = mensal × meses e economia sobre o mensal', () => {
    const byId = Object.fromEntries(LANDING_PLANS.map((plan) => [plan.id, plan]));
    expect(byId.MONTHLY).toMatchObject({ monthlyEquivalentCents: 9990, totalCents: 9990 });
    expect(byId.QUARTERLY).toMatchObject({
      monthlyEquivalentCents: 9495,
      totalCents: 28485,
      savingsCents: 1485,
    });
    expect(byId.SEMIANNUAL).toMatchObject({
      monthlyEquivalentCents: 8995,
      totalCents: 53970,
      savingsCents: 5970,
    });
    expect(byId.ANNUAL).toMatchObject({
      monthlyEquivalentCents: 8495,
      totalCents: 101940,
      savingsCents: 17940,
    });
  });

  it('destaca só o maior desconto (verdade matemática, não "mais vendido")', () => {
    expect(LANDING_PLANS.filter((plan) => plan.isBestValue).map((plan) => plan.id)).toEqual([
      'ANNUAL',
    ]);
  });

  it('o padrão do seletor é o plano recomendado do catálogo', () => {
    const recommended = SUBSCRIPTION_PLANS.find((plan) => plan.recommended)?.id;
    expect(LANDING_PLANS.find((plan) => plan.isDefault)?.id).toBe(recommended);
  });

  it('sem nenhum desconto no catálogo, nenhum plano ganha destaque', () => {
    const flat = buildLandingPlans(
      [
        {
          id: 'MONTHLY',
          label: 'Mensal',
          priceCents: 1000,
          monthlyCents: 1000,
          periodDays: 30,
          months: 1,
          discountPercent: 0,
          recommended: true,
        },
      ],
      1000,
    );
    expect(flat[0]?.isBestValue).toBe(false);
    expect(flat[0]?.savingsCents).toBe(0);
  });
});

describe('formatação', () => {
  it('formata centavos em reais (pt-BR)', () => {
    expect(formatBRL(101940)).toBe(`R$${NBSP}1.019,40`);
    expect(formatAmount(8495)).toBe('84,95');
  });

  it('descreve a periodicidade da cobrança', () => {
    expect(billingCadence(1)).toBe('por mês');
    expect(billingCadence(3)).toBe('a cada 3 meses');
    expect(billingCadence(12)).toBe('por ano');
  });

  it('leva o plano para a anamnese pelo parâmetro existente', () => {
    expect(anamnesisHref('ANNUAL')).toBe('/anamnese?plano=ANNUAL');
  });

  it('a oferta inclui treino, nutrição, acompanhamento e o respaldo CREF', () => {
    const titles = OFFER_INCLUDES.map((item) => item.title).join(' | ');
    expect(titles).toMatch(/Plano de treino individual/);
    expect(titles).toMatch(/Plano alimentar integrado/);
    expect(titles).toMatch(/Check-ins/);
    expect(titles).toMatch(/supervisão profissional/);
  });

  it('"a partir de" é a menor mensalidade real do catálogo', () => {
    const lowest = Math.min(...SUBSCRIPTION_PLANS.map((plan) => plan.monthlyCents));
    expect(lowestMonthlyCents()).toBe(lowest);
  });
});

describe('lowestDailyCents', () => {
  it('converte a menor mensalidade em custo por dia, arredondando para cima', () => {
    expect(lowestDailyCents()).toBe(280);
    expect(lowestDailyCents() * 365).toBeGreaterThanOrEqual(lowestMonthlyCents() * 12);
  });
});
