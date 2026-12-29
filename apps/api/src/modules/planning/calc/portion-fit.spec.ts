import { describe, expect, it } from 'vitest';

import { fitPortions, isProteinSource, type PortionDraft } from './portion-fit';

const RICE = { energyKcal: 128, proteinG: 2.5 };
const CHICKEN = { energyKcal: 159, proteinG: 32 };
const CARROT = { energyKcal: 30, proteinG: 0.8 };
const OIL = { energyKcal: 884, proteinG: 0 };

const plate = (oilGrams = 5): PortionDraft[] => [
  { grams: 120, food: RICE },
  { grams: 100, food: CHICKEN },
  { grams: 80, food: CARROT, fixed: true },
  { grams: oilGrams, food: OIL, fixed: true },
];

const totals = (items: readonly PortionDraft[], factors: readonly number[]) =>
  items.reduce(
    (sum, { grams, food }, index) => ({
      energyKcal: sum.energyKcal + (food.energyKcal * grams * (factors[index] ?? 0)) / 100,
      proteinG: sum.proteinG + (food.proteinG * grams * (factors[index] ?? 0)) / 100,
    }),
    { energyKcal: 0, proteinG: 0 },
  );

describe('ajuste das porções', () => {
  it('fecha energia e proteína no arroz e no frango, sem multiplicar legumes nem óleo', () => {
    const { factors, reached } = fitPortions(plate(), { energyKcal: 600, proteinG: 45 });
    expect(reached).toBe(true);
    expect(factors.slice(2)).toEqual([1, 1]);
    const { energyKcal, proteinG } = totals(plate(), factors);
    expect(energyKcal).toBeCloseTo(600);
    expect(proteinG).toBeCloseTo(45);
  });

  it('refeição muito maior que o rascunho volta a crescer por inteiro', () => {
    const { factors, reached } = fitPortions(plate(), { energyKcal: 1_100, proteinG: 60 });
    expect(reached).toBe(true);
    expect(factors[2]).toBeGreaterThan(1);
    expect(factors[2]).toBe(factors[0]);
  });

  it('prato só de frango e salada não vira o dobro de frango para fechar a energia', () => {
    const salad = plate(8).slice(1);
    const { factors } = fitPortions(salad, { energyKcal: 400, proteinG: 35 });
    expect(totals(salad, factors).proteinG).toBeCloseTo(35);
  });

  it('prato só de itens fixos acompanha a energia da refeição', () => {
    expect(
      fitPortions(plate().slice(2), { energyKcal: 136.4, proteinG: 0 }).factors[0],
    ).toBeCloseTo(2);
  });

  it('meta fora do alcance do prato é avisada', () => {
    expect(fitPortions(plate(), { energyKcal: 4_000, proteinG: 45 }).reached).toBe(false);
  });

  it('reconhece a fonte de proteína pela parte da energia que vem dela', () => {
    expect(isProteinSource(CHICKEN)).toBe(true);
    expect(isProteinSource(RICE)).toBe(false);
    expect(isProteinSource({ energyKcal: 0, proteinG: 0 })).toBe(false);
  });
});
