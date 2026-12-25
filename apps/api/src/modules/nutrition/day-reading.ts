import type { DailyTargets, FoodLogItem } from '@movivo/shared';

import { fold } from '../planning/tasks/common';

export const DAY_SIGNALS = [
  'ENERGY_HIGH',
  'PROTEIN_LOW',
  'ENERGY_LOW',
  'FIBER_LOW',
  'SWEET_DRINKS',
  'WATER_LOW',
  'PROTEIN_ABOVE',
] as const;

export interface DaySignal {
  kind: (typeof DAY_SIGNALS)[number];
  foods?: string[];
}

export type LoggedFood = Pick<FoodLogItem, 'label' | 'grams'>;

export interface DayToRead {
  strategy: string;
  targets: Pick<DailyTargets, 'energyKcal' | 'proteinG' | 'fiberG' | 'waterMl'>;
  menuKcal: number | null;
  consumed: { energyKcal: number; proteinG: number; fiberG: number };
  waterMl: number | null;
  meals: ReadonlyArray<{ foods: readonly LoggedFood[] }>;
  complete: boolean;
}

const ENERGY_CEILING = 1.1;
const ENOUGH = 0.85;
const ENOUGH_FIBER = 0.7;
const ENOUGH_WATER = 0.6;
const PROTEIN_THAT_HELPS = 1.3;
const SWEET_DRINK_MEALS = 2;
const SWEET_DRINK_ML = 500;
const SWEET_DRINKS_SHOWN = 4;
const SWEET_DRINK =
  /\b(sucos?|refrigerantes?|refri|nectar|refrescos?|limonada|laranjada|guarana|coca(-cola)?|caldo de cana|garapa|energeticos?|milk ?shake|cha gelado)\b/;
const SUGAR_FREE = /\b(zero|diet|light|sem acucar|sem adicao de acucar)\b/;
const LIQUID_ENERGY_HELPS: ReadonlySet<string> = new Set(['SURPLUS', 'PERFORMANCE_FUELING']);

function sweetDrinksOf(foods: readonly LoggedFood[]): LoggedFood[] {
  return foods.filter(({ label }) => {
    const name = fold(label);
    return SWEET_DRINK.test(name) && !SUGAR_FREE.test(name);
  });
}

function sweetDrinks({ strategy, meals }: DayToRead): string[] {
  if (LIQUID_ENERGY_HELPS.has(strategy)) return [];
  const byMeal = meals.map((meal) => sweetDrinksOf(meal.foods)).filter((found) => found.length > 0);
  const drinks = byMeal.flat();
  const total = drinks.reduce((sum, drink) => sum + drink.grams, 0);
  if (byMeal.length < SWEET_DRINK_MEALS && total < SWEET_DRINK_ML) return [];
  return [...new Set(drinks.map((drink) => drink.label))].slice(0, SWEET_DRINKS_SHOWN);
}

export function dayReading(day: DayToRead): DaySignal[] {
  const { targets, consumed, waterMl, complete } = day;
  const { min, max } = targets.energyKcal;
  const menuKcal = day.menuKcal ?? min;
  const short = (eaten: number, target: number, enough: number) =>
    complete && eaten < target * enough;
  const drinks = sweetDrinks(day);
  const found: Record<DaySignal['kind'], boolean> = {
    ENERGY_HIGH: consumed.energyKcal > Math.max(max, menuKcal) * ENERGY_CEILING,
    PROTEIN_LOW: short(consumed.proteinG, targets.proteinG, ENOUGH),
    ENERGY_LOW: short(consumed.energyKcal, Math.min(min, menuKcal), ENOUGH),
    FIBER_LOW: short(consumed.fiberG, targets.fiberG, ENOUGH_FIBER),
    SWEET_DRINKS: drinks.length > 0,
    WATER_LOW: waterMl !== null && waterMl > 0 && short(waterMl, targets.waterMl, ENOUGH_WATER),
    PROTEIN_ABOVE: consumed.proteinG > targets.proteinG * PROTEIN_THAT_HELPS,
  };
  return DAY_SIGNALS.filter((kind) => found[kind]).map((kind) =>
    kind === 'SWEET_DRINKS' ? { kind, foods: drinks } : { kind },
  );
}
