import { describe, expect, it } from 'vitest';

import type { FoodCandidate } from '../calc/menu';
import type { NutritionInput, NutritionOutput } from './nutrition';
import {
  balanceMealProtein,
  fitDayTargets,
  foodIdResolver,
  repairNutrition,
} from './nutrition-repair';

const food = (id: string, name: string): FoodCandidate => ({
  id,
  name,
  category: 'Carnes e derivados',
  energyKcal: 150,
  proteinG: 30,
  carbsG: 0,
  fatG: 3,
  fiberG: 0,
});

const FOODS = [
  food('0f3a9c1e-1111', 'Frango, peito, grelhado'),
  food('0f3a9c1e-2222', 'Patinho, moído, refogado'),
  food('7b2e4d00-3333', 'Pescada, filé, assado'),
];

const bound = (min: number, max: number, proteinMax: number | null = 192) => ({
  energyKcal: { min, max },
  proteinG: { min: 144, max: proteinMax },
  fatMinG: 56,
  fiberMinG: 25,
  waterMinMl: 2_800,
  expenditureKcal: 2_600,
});

const input = (over: Partial<NutritionInput> = {}): NutritionInput => ({
  strategy: 'DEFICIT',
  weightKg: 80,
  bounds: { trainingDay: bound(2_000, 2_200), restDay: bound(1_800, 2_000) },
  mealsPerDay: 3,
  usualMeals: ['BREAKFAST', 'LUNCH', 'DINNER'],
  dietaryRestrictions: [],
  allowedSupplements: [],
  proteinPerMealMinG: 25,
  maxWeeklyWeightLossPct: null,
  cookingCapacity: 'BASIC',
  foodBudgetMonthlyBrl: null,
  mealsOutsideHomePerWeek: 0,
  foods: FOODS,
  dailyBudgetBrl: null,
  cheapestMenu: false,
  energyAdjustmentKcal: 0,
  ...over,
});

const day = (min: number, max: number, proteinG: number, fatG: number) => ({
  energyKcal: { min, max },
  proteinG,
  carbsG: 999,
  fatG,
  fiberG: 20,
  waterMl: 2_500,
});

const meal = (slot: NutritionOutput['meals'][number]['slot'], proteinG: number) => ({
  slot,
  energyShare: 0.25,
  proteinG,
  guidance: 'Refeição',
});

describe('foodIdResolver', () => {
  const resolve = foodIdResolver(FOODS);

  it('mantém id exato e corrige prefixo único ou nome do alimento', () => {
    expect(resolve('0f3a9c1e-1111')).toBe('0f3a9c1e-1111');
    expect(resolve('7b2e4d00')).toBe('7b2e4d00-3333');
    expect(resolve('frango, peito, grelhado')).toBe('0f3a9c1e-1111');
  });

  it('não adivinha com prefixo curto, ambíguo ou alimento desconhecido', () => {
    expect(resolve('7b2e')).toBe('7b2e');
    expect(resolve('0f3a9c1e')).toBe('0f3a9c1e');
    expect(resolve('picanha')).toBe('picanha');
  });
});

describe('fitDayTargets', () => {
  it('leva energia, proteína e mínimos para dentro dos limites e fecha os carboidratos', () => {
    expect(fitDayTargets(day(1_900, 2_300, 100, 70), bound(2_000, 2_200), input())).toEqual({
      energyKcal: { min: 2_000, max: 2_200 },
      proteinG: 144,
      carbsG: 224,
      fatG: 70,
      fiberG: 25,
      waterMl: 2_800,
    });
  });

  it('respeita a perda semanal máxima como piso de energia', () => {
    const fitted = fitDayTargets(
      day(1_900, 2_100, 200, 50),
      bound(2_000, 2_200),
      input({ maxWeeklyWeightLossPct: 0.5 }),
    );
    expect(fitted).toMatchObject({
      energyKcal: { min: 2_160, max: 2_160 },
      proteinG: 192,
      carbsG: 222,
      fatG: 56,
    });
  });

  it('sem teto de proteína nem mínimos, guarda o valor e não deixa carboidrato abaixo do piso', () => {
    const open = { ...bound(2_000, 2_000, null), fatMinG: null, fiberMinG: null, waterMinMl: null };
    expect(fitDayTargets(day(2_000, 2_000, 300, 100), open, input())).toEqual({
      energyKcal: { min: 2_000, max: 2_000 },
      proteinG: 300,
      carbsG: 20,
      fatG: 100,
      fiberG: 20,
      waterMl: 2_500,
    });
  });
});

describe('balanceMealProtein', () => {
  it('distribui a proteína do dia na proporção das refeições, sobra na maior', () => {
    const meals = [meal('BREAKFAST', 10), meal('LUNCH', 10), meal('DINNER', 10)];
    expect(balanceMealProtein(meals, 32, null).map((m) => m.proteinG)).toEqual([10, 11, 11]);
  });

  it('refeições principais não ficam abaixo do mínimo por refeição', () => {
    const meals = [meal('BREAKFAST', 40), meal('AFTERNOON_SNACK', 18), meal('DINNER', 45)];
    expect(balanceMealProtein(meals, 120, 50).map((m) => m.proteinG)).toEqual([50, 21, 52]);
  });

  it('sem proteína nas refeições, não mexe', () => {
    const meals = [meal('BREAKFAST', 0), meal('LUNCH', 0)];
    expect(balanceMealProtein(meals, 150, 25)).toEqual(meals);
  });
});

describe('repairNutrition', () => {
  it('ajusta os dois dias, as proteínas das refeições e os ids dos alimentos', () => {
    const output: NutritionOutput = {
      strategy: 'DEFICIT',
      summary: 'Déficit moderado.',
      trainingDay: day(2_100, 2_150, 160, 60),
      restDay: day(1_700, 1_900, 150, 60),
      meals: [
        {
          ...meal('LUNCH', 70),
          energyShare: 0.5,
          options: [
            {
              title: 'Frango',
              estimatedCostBrl: 8,
              items: [
                { foodId: '7b2e4d00', grams: 150, swaps: [{ foodId: 'Frango, peito, grelhado' }] },
              ],
            },
            {
              title: 'Patinho',
              estimatedCostBrl: 9,
              items: [{ foodId: '0f3a9c1e-2222', grams: 150, swaps: [] }],
            },
          ],
        },
        { ...meal('DINNER', 80), energyShare: 0.5 },
      ],
      guidelines: ['Beba água ao longo do dia.'],
      supplements: [],
    };
    const repaired = repairNutrition(input(), output);
    expect(repaired.trainingDay.energyKcal).toEqual({ min: 2_100, max: 2_150 });
    expect(repaired.restDay.energyKcal).toEqual({ min: 1_800, max: 1_900 });
    expect(repaired.meals.map((m) => m.proteinG)).toEqual([70, 80]);
    const [lunch] = repaired.meals;
    expect(lunch?.options?.[0]?.items[0]?.foodId).toBe('7b2e4d00-3333');
    expect(lunch?.options?.[0]?.items[0]?.swaps[0]?.foodId).toBe('0f3a9c1e-1111');
    expect(output.meals[0]?.options?.[0]?.items[0]?.foodId).toBe('7b2e4d00');
  });
});
