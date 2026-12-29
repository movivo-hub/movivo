import { searchTerms, singular } from '../catalog/foods/food-totals';
import { fold } from '../planning/tasks/common';

interface Portion {
  label: string;
  grams: number;
}

interface Dish {
  grams: number;
  words: ReadonlySet<string>;
}

const WEIGHED = /(\d+(?:[.,]\d+)?)\s*(kg|g|gr|gramas?)\b([^\d\n,;.]+)/g;
const SERVED_APART = /\bcom (?:salada|alface|legumes|verduras|suco|cafe|agua|refrigerante)\b.*/;
const PREPARATION = /^(?:cozid|grelhad|assad|frit|refogad|cr|quent|fri)(?:o|a|u|ua)$/;
const TOLERANCE = 1.25;
const MAX_WORDS = 100;

const wordsOf = (text: string) =>
  searchTerms(text, MAX_WORDS)
    .map(singular)
    .filter((word) => !PREPARATION.test(word));

function dishesIn(text: string): Dish[] {
  return [...fold(text).matchAll(WEIGHED)].flatMap(([, amount = '', unit, said = '']) => {
    const dish = said.replace(SERVED_APART, '');
    if (!/ com /.test(dish)) return [];
    const weight = Number(amount.replace(',', '.'));
    return [{ grams: unit === 'kg' ? weight * 1_000 : weight, words: new Set(wordsOf(dish)) }];
  });
}

export function shareDishWeight<T extends Portion>(text: string, items: readonly T[]): T[] {
  const said = new Set(wordsOf(text));
  const nameOf = ({ label }: Portion) => {
    const [first = '', ...others] = wordsOf(label);
    return said.has(first) ? [first] : others;
  };
  return dishesIn(text).reduce<T[]>(
    (shared, dish) => {
      const inDish = shared.filter((item) => nameOf(item).some((word) => dish.words.has(word)));
      const total = inDish.reduce((sum, item) => sum + item.grams, 0);
      if (inDish.length < 2 || total <= dish.grams * TOLERANCE) return shared;
      return shared.map((item) =>
        inDish.includes(item)
          ? { ...item, grams: Math.max(1, Math.round((item.grams * dish.grams) / total)) }
          : item,
      );
    },
    [...items],
  );
}
