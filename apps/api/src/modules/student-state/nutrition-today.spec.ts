import type { DailyTargets } from '@movivo/shared';
import { describe, expect, it } from 'vitest';

import { nutritionToday, type TodayFoodLog } from './nutrition-today';

const targets = (kcal: number, carbsG: number): DailyTargets => ({
  energyKcal: { min: kcal - 100, max: kcal + 100 },
  proteinG: 130,
  carbsG,
  fatG: 60,
  fiberG: 25,
  waterMl: 2_500,
});

const PLAN = { trainingDay: targets(2_100, 240), restDay: targets(1_800, 170) };

const BREAKFAST: TodayFoodLog = {
  meal: 'BREAKFAST',
  items: [
    { label: 'Pão francês', grams: 50 },
    { label: 'Ovo mexido', grams: 100.4 },
  ],
  totals: { energyKcal: 345.6, proteinG: 18.2, carbsG: 30.4, fatG: 15.1, fiberG: 1.6 },
};

const LUNCH: TodayFoodLog = {
  meal: 'LUNCH',
  items: [{ label: 'Arroz, feijão e frango', grams: 420 }],
  totals: { energyKcal: 680, proteinG: 48, carbsG: 82, fatG: 14, fiberG: 9 },
};

describe('nutrição de hoje para o chat', () => {
  it('lista as refeições registradas e quanto falta para as metas do dia de treino', () => {
    const today = nutritionToday({
      date: '2026-12-16',
      trainingDay: true,
      raceDay: null,
      plan: PLAN,
      logs: [BREAKFAST, LUNCH],
    });

    expect(today).toEqual({
      date: '2026-12-16',
      dayType: 'TRAINING',
      meals: [
        {
          meal: 'BREAKFAST',
          items: [
            { label: 'Pão francês', grams: 50 },
            { label: 'Ovo mexido', grams: 100 },
          ],
          totals: { energyKcal: 346, proteinG: 18, carbsG: 30, fatG: 15, fiberG: 2 },
        },
        {
          meal: 'LUNCH',
          items: [{ label: 'Arroz, feijão e frango', grams: 420 }],
          totals: { energyKcal: 680, proteinG: 48, carbsG: 82, fatG: 14, fiberG: 9 },
        },
      ],
      consumed: { energyKcal: 1_026, proteinG: 66, carbsG: 112, fatG: 29, fiberG: 11 },
      targets: {
        energyKcal: { min: 2_000, max: 2_200 },
        proteinG: 130,
        carbsG: 240,
        fatG: 60,
        fiberG: 25,
      },
      remaining: {
        energyKcal: { min: 974, max: 1_174 },
        proteinG: 64,
        carbsG: 128,
        fatG: 31,
        fiberG: 14,
      },
    });
  });

  it('usa a meta do descanso sem treino e não mostra falta negativa', () => {
    const big: TodayFoodLog = {
      meal: 'DINNER',
      items: [{ label: 'Pizza', grams: 600 }],
      totals: { energyKcal: 2_000, proteinG: 80, carbsG: 200, fatG: 90, fiberG: 8 },
    };

    const today = nutritionToday({
      date: '2026-12-16',
      trainingDay: false,
      raceDay: null,
      plan: PLAN,
      logs: [big],
    });

    expect(today.dayType).toBe('REST');
    expect(today.targets.carbsG).toBe(170);
    expect(today.remaining).toEqual({
      energyKcal: { min: 0, max: 0 },
      proteinG: 50,
      carbsG: 0,
      fatG: 0,
      fiberG: 17,
    });
  });

  it('sem registro hoje, falta a meta inteira', () => {
    const today = nutritionToday({
      date: '2026-12-16',
      trainingDay: false,
      raceDay: null,
      plan: PLAN,
      logs: [],
    });

    expect(today.meals).toEqual([]);
    expect(today.consumed).toEqual({
      energyKcal: 0,
      proteinG: 0,
      carbsG: 0,
      fatG: 0,
      fiberG: 0,
    });
    expect(today.remaining.energyKcal).toEqual({ min: 1_700, max: 1_900 });
  });
});
