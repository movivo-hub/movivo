import type { DailyTargets } from '@movivo/shared';

import { minIntakeForWeeklyLoss } from '../calc/energy';
import type { DraftMeal, FoodCandidate } from '../calc/menu';
import { fold } from './common';
import type { NutritionInput, NutritionOutput } from './nutrition';

const MIN_CARBS_G = 20;
const MIN_ID_PREFIX = 8;
const MAIN_MEALS = new Set(['BREAKFAST', 'LUNCH', 'DINNER']);

type DayKey = 'trainingDay' | 'restDay';
type DayBounds = NutritionInput['bounds'][DayKey];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

const single = <T>(list: readonly T[]): T | undefined => (list.length === 1 ? list[0] : undefined);

export function foodIdResolver(foods: readonly FoodCandidate[]): (id: string) => string {
  const ids = new Set(foods.map((food) => food.id));
  return (id) => {
    if (ids.has(id)) return id;
    const byPrefix =
      id.length >= MIN_ID_PREFIX
        ? single(foods.filter((food) => food.id.startsWith(id)))
        : undefined;
    const byName = single(foods.filter((food) => fold(food.name) === fold(id)));
    return (byPrefix ?? byName)?.id ?? id;
  };
}

function resolveMealFoods(meal: DraftMeal, resolve: (id: string) => string): DraftMeal {
  if (!meal.options) return meal;
  return {
    ...meal,
    options: meal.options.map((option) => ({
      ...option,
      items: option.items.map((item) => ({
        ...item,
        foodId: resolve(item.foodId),
        swaps: item.swaps.map((swap) => ({ ...swap, foodId: resolve(swap.foodId) })),
      })),
    })),
  };
}

function energyFloor(bound: DayBounds, input: NutritionInput): number {
  if (input.maxWeeklyWeightLossPct === null) return bound.energyKcal.min;
  const floor = minIntakeForWeeklyLoss(
    bound.expenditureKcal,
    input.weightKg,
    input.maxWeeklyWeightLossPct,
  );
  return Math.min(bound.energyKcal.max, Math.max(bound.energyKcal.min, Math.ceil(floor)));
}

export function fitDayTargets(
  day: DailyTargets,
  bound: DayBounds,
  input: NutritionInput,
): DailyTargets {
  const floor = energyFloor(bound, input);
  const ceiling = bound.energyKcal.max;
  const min = Math.round(clamp(day.energyKcal.min, floor, ceiling));
  const max = Math.round(clamp(day.energyKcal.max, min, ceiling));
  const proteinG = Math.round(
    clamp(day.proteinG, bound.proteinG.min, bound.proteinG.max ?? Number.POSITIVE_INFINITY),
  );
  const fatG = Math.max(day.fatG, Math.ceil(bound.fatMinG ?? 0));
  const midpoint = (min + max) / 2;
  const carbsG = Math.max(MIN_CARBS_G, Math.round((midpoint - proteinG * 4 - fatG * 9) / 4));
  return {
    energyKcal: { min, max },
    proteinG,
    carbsG,
    fatG,
    fiberG: Math.max(day.fiberG, Math.ceil(bound.fiberMinG ?? 0)),
    waterMl: Math.max(day.waterMl, Math.ceil(bound.waterMinMl ?? 0)),
  };
}

export function balanceMealProtein(
  meals: readonly DraftMeal[],
  dayProteinG: number,
  mainMealMinG: number | null,
): DraftMeal[] {
  const total = meals.reduce((sum, meal) => sum + meal.proteinG, 0);
  if (total <= 0) return [...meals];
  const scaled = meals.map((meal) => ({
    meal,
    proteinG: Math.round((meal.proteinG * dayProteinG) / total),
  }));
  const largest = scaled.reduce((best, entry) => (entry.proteinG > best.proteinG ? entry : best));
  largest.proteinG += dayProteinG - scaled.reduce((sum, entry) => sum + entry.proteinG, 0);
  const floorOf = (meal: DraftMeal) =>
    MAIN_MEALS.has(meal.slot) && mainMealMinG !== null ? Math.ceil(mainMealMinG) : 0;
  return scaled.map(({ meal, proteinG }) => ({
    ...meal,
    proteinG: Math.max(proteinG, floorOf(meal)),
  }));
}

export function repairNutrition(input: NutritionInput, output: NutritionOutput): NutritionOutput {
  const resolve = foodIdResolver(input.foods);
  const trainingDay = fitDayTargets(output.trainingDay, input.bounds.trainingDay, input);
  const restDay = fitDayTargets(output.restDay, input.bounds.restDay, input);
  const meals = balanceMealProtein(
    output.meals.map((meal) => resolveMealFoods(meal, resolve)),
    restDay.proteinG,
    input.proteinPerMealMinG,
  );
  return { ...output, trainingDay, restDay, meals };
}
