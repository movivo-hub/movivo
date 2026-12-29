import type { FoodLogItem, MealSlot } from '@movivo/shared';

import { searchName } from '../catalog/foods/food-totals';
import type { FoodLogInput } from './food-log-task';

export const USUAL_DAYS = 60;
const USUAL_FOODS = 40;
const RECENT_MEALS = 12;
const LABEL_CHARS = 80;

export interface EatenMeal {
  loggedOn: string;
  meal: MealSlot;
  items: readonly Pick<FoodLogItem, 'label' | 'grams'>[];
}

const portionOf = ({ label, grams }: Pick<FoodLogItem, 'label' | 'grams'>) => ({
  label: label.slice(0, LABEL_CHARS),
  grams: Math.round(grams),
});

export function eatenLately(
  newestFirst: readonly EatenMeal[],
  today: string,
  yesterday: string,
): Pick<FoodLogInput, 'usual' | 'recent'> {
  const usual = new Map<string, { label: string; grams: number }>();
  for (const food of newestFirst.flatMap((meal) => meal.items)) {
    const name = searchName(food.label);
    if (!usual.has(name)) usual.set(name, portionOf(food));
  }
  return {
    usual: [...usual.values()].slice(0, USUAL_FOODS),
    recent: newestFirst
      .filter(({ loggedOn }) => loggedOn === today || loggedOn === yesterday)
      .slice(0, RECENT_MEALS)
      .map(({ loggedOn, meal, items }) => ({
        day: loggedOn === today ? ('HOJE' as const) : ('ONTEM' as const),
        meal,
        items: items.map(portionOf),
      })),
  };
}
