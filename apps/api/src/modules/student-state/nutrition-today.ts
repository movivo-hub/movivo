import type { DailyTargets, FoodLogItem, NutrientTotals } from '@movivo/shared';

import { targetsForDay, type RaceDay } from '../races/race-day';

export interface TodayFoodLog {
  meal: string;
  items: readonly Pick<FoodLogItem, 'label' | 'grams'>[];
  totals: Pick<NutrientTotals, 'energyKcal' | 'proteinG' | 'carbsG' | 'fatG' | 'fiberG'>;
}

export interface NutritionTodayInput {
  date: string;
  trainingDay: boolean;
  raceDay: RaceDay | null;
  plan: { trainingDay: DailyTargets; restDay: DailyTargets };
  logs: readonly TodayFoodLog[];
}

type Totals = TodayFoodLog['totals'];

const left = (target: number, consumed: number) => Math.max(0, Math.round(target - consumed));

function rounded(totals: Totals): Totals {
  return {
    energyKcal: Math.round(totals.energyKcal),
    proteinG: Math.round(totals.proteinG),
    carbsG: Math.round(totals.carbsG),
    fatG: Math.round(totals.fatG),
    fiberG: Math.round(totals.fiberG),
  };
}

export function nutritionToday(input: NutritionTodayInput) {
  const dayType = input.trainingDay ? 'TRAINING' : 'REST';
  const targets = targetsForDay(input.plan, dayType, input.raceDay);
  const consumed = input.logs.reduce<Totals>(
    (sum, log) => ({
      energyKcal: sum.energyKcal + log.totals.energyKcal,
      proteinG: sum.proteinG + log.totals.proteinG,
      carbsG: sum.carbsG + log.totals.carbsG,
      fatG: sum.fatG + log.totals.fatG,
      fiberG: sum.fiberG + log.totals.fiberG,
    }),
    { energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0, fiberG: 0 },
  );
  return {
    date: input.date,
    dayType,
    meals: input.logs.map((log) => ({
      meal: log.meal,
      items: log.items.map((item) => ({ label: item.label, grams: Math.round(item.grams) })),
      totals: rounded(log.totals),
    })),
    consumed: rounded(consumed),
    targets: {
      energyKcal: targets.energyKcal,
      proteinG: targets.proteinG,
      carbsG: targets.carbsG,
      fatG: targets.fatG,
      fiberG: targets.fiberG,
    },
    remaining: {
      energyKcal: {
        min: left(targets.energyKcal.min, consumed.energyKcal),
        max: left(targets.energyKcal.max, consumed.energyKcal),
      },
      proteinG: left(targets.proteinG, consumed.proteinG),
      carbsG: left(targets.carbsG, consumed.carbsG),
      fatG: left(targets.fatG, consumed.fatG),
      fiberG: left(targets.fiberG, consumed.fiberG),
    },
  };
}
