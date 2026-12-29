import type { FoodLogItem } from '@movivo/shared';

import { searchTerms, singular } from '../catalog/foods/food-totals';

export type EatenFood = Pick<FoodLogItem, 'foodItemId' | 'label' | 'grams'>;

const MAX_TERMS = 60;

const termsOf = (text: string) => searchTerms(text, MAX_TERMS).map(singular);
const mainTerm = (food: EatenFood) => termsOf(food.label)[0];

const sameId = (a: EatenFood, b: EatenFood) =>
  a.foodItemId !== null && a.foodItemId === b.foodItemId;

const isTheSame = (a: EatenFood, b: EatenFood) =>
  sameId(a, b) || termsOf(a.label).join(' ') === termsOf(b.label).join(' ');

const isAlike = (a: EatenFood, b: EatenFood) => sameId(a, b) || mainTerm(a) === mainTerm(b);

export function extrasOf<T extends EatenFood>(seen: readonly T[], told: readonly EatenFood[]): T[] {
  return seen.filter((food) => !told.some((known) => isAlike(food, known)));
}

export function sharesFoods(a: readonly EatenFood[], b: readonly EatenFood[]): boolean {
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const common = shorter.length - extrasOf(shorter, longer).length;
  return common > 0 && common * 2 >= shorter.length;
}

export function sameFoods(a: readonly EatenFood[], b: readonly EatenFood[]): boolean {
  return (
    a.length > 0 &&
    a.length === b.length &&
    a.every((food) => b.some((other) => isTheSame(food, other)))
  );
}

export function sameReading(a: readonly EatenFood[], b: readonly EatenFood[]): boolean {
  return (
    sameFoods(a, b) &&
    a.every((food) => b.some((other) => isTheSame(food, other) && food.grams === other.grams))
  );
}

export function namesFoodOf(text: string, foods: readonly EatenFood[]): boolean {
  const said = new Set(termsOf(text));
  return foods.some((food) => said.has(mainTerm(food) ?? ''));
}
