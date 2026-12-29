import { normalizeFoodName } from './food-name';

export interface Portion {
  grams: number;
  name?: string;
  unit?: { singular: string; plural: string };
  units?: number;
}

const LIQUID =
  /^(leite(?!,? (condensado|em p[oó]))|bebida|suco|[aá]gua|caldo|vitamina|refresco|caf[eé]|ch[aá])\b/i;

const PREPARATION =
  /^(cru|crua|cozid[oa]|assad[oa]|grelhad[oa]|mexid[oa]|frit[oa]|refogad[oa]|torrad[oa]|salgad[oa])$/;

const plain = (word: string) =>
  word
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();

const lowerFirst = (text: string) => text.charAt(0).toLocaleLowerCase('pt-BR') + text.slice(1);

const inPlural = (word: string) => {
  if (word === 'francês') return 'franceses';
  return PREPARATION.test(plain(word)) ? `${word}s` : word;
};

export function isLiquid(name: string): boolean {
  return LIQUID.test(name.trim());
}

export function quantityLabel(portion: Portion): string {
  const { grams, name, unit, units } = portion;
  if (unit && units && Number.isInteger(units)) {
    return `${units} ${units === 1 ? unit.singular : unit.plural}`;
  }
  return `${grams} ${name && isLiquid(name) ? 'ml' : 'g'}`;
}

function repeatedWords(unit: readonly string[], food: readonly string[]): number {
  for (let size = Math.min(unit.length, food.length); size > 0; size -= 1) {
    const tail = unit.slice(-size);
    if (tail.every((word, index) => plain(word) === plain(food[index] ?? ''))) return size;
  }
  return 0;
}

export function portionLabel(portion: Portion & { name: string }): string {
  const quantity = quantityLabel(portion);
  const food = lowerFirst(normalizeFoodName(portion.name));
  const { unit, units } = portion;
  if (!unit || !units || !Number.isInteger(units)) return `${quantity} de ${food}`;
  const unitWords = unit.singular.split(' ');
  const foodWords = food.split(' ');
  const repeated = repeatedWords(unitWords, foodWords);
  if (repeated === unitWords.length) {
    const rest = foodWords.slice(repeated).map((word) => (units === 1 ? word : inPlural(word)));
    return [quantity, ...rest].join(' ');
  }
  if (repeated > 0) return [...quantity.split(' ').slice(0, -repeated), food].join(' ');
  return plain(unitWords[0] ?? '') === plain(foodWords[0] ?? '')
    ? `${quantity} (${foodWords.slice(1).join(' ')})`
    : `${quantity} de ${food}`;
}
