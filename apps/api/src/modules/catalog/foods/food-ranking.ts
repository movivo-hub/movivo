import { normalizeFoodName } from '@movivo/shared';

import { everydayRank } from './everyday-foods';
import { searchName, searchTerms, singular } from './food-totals';

export interface NamedFood {
  name: string;
  category: string;
}

const COOKED_CATEGORIES = [
  'Cereais e derivados',
  'Carnes e derivados',
  'Pescados',
  'Leguminosas',
  'Ovos',
];
const MAX_TERMS = 12;
const RAW = /\bcr(u|ua|us|uas)\b/;
const POWDER = /\bpo\b/;
const EATEN_RAW = /^(aveia|granola|quinoa)\b/;
const COOKED_VEGETABLE =
  /^(mandioca|inhame|cara|batata|abobora|abobrinha|chuchu|vagem|berinjela|quiabo|jilo|maxixe|pao de queijo)\b/;

export function needsCooking(food: NamedFood): boolean {
  const name = searchName(food.name);
  if (!RAW.test(name) || EATEN_RAW.test(name)) return false;
  return (
    COOKED_CATEGORIES.some((category) => food.category.startsWith(category)) ||
    COOKED_VEGETABLE.test(name)
  );
}

function servedAsAsked(query: string, food: NamedFood): boolean {
  const asked = searchName(query);
  return (
    (RAW.test(asked) || !needsCooking(food)) &&
    (POWDER.test(asked) || !POWDER.test(searchName(food.name)))
  );
}

const wordsOf = (text: string) => searchName(text).split(' ').map(singular);
const termsOf = (query: string) => searchTerms(query, MAX_TERMS).map(singular);
const namesOf = (food: NamedFood) =>
  [food.name, normalizeFoodName(food.name)].map((name) => wordsOf(name).join(' '));

const namesEvery = (terms: readonly string[], food: NamedFood) => {
  const words = new Set(namesOf(food).flatMap((name) => name.split(' ')));
  return terms.every((term) => words.has(term));
};

const firstDifference = (a: readonly number[], b: readonly number[]) =>
  a.map((value, index) => value - (b[index] ?? 0)).find((difference) => difference !== 0) ?? 0;

export function findFoods<T extends NamedFood>(query: string, foods: readonly T[]): T[] {
  const terms = termsOf(query);
  const [first] = terms;
  if (!first) return [];
  return foods
    .filter((food) => terms.every((term) => namesOf(food).join(' ').includes(term)))
    .map((food) => ({
      food,
      order: [
        namesEvery(terms, food) ? 0 : 1,
        servedAsAsked(query, food) ? 0 : 1,
        namesOf(food).some((name) => name.startsWith(first)) ? 0 : 1,
        everydayRank(food.name),
        food.name.length,
      ],
    }))
    .sort((a, b) => firstDifference(a.order, b.order))
    .map(({ food }) => food);
}

export function bestFood<T extends NamedFood>(label: string, foods: readonly T[]): T | null {
  const [best] = findFoods(label, foods);
  return best && servedAsAsked(label, best) && namesEvery(termsOf(label), best) ? best : null;
}
