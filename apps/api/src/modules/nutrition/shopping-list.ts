import {
  isLiquid,
  normalizeFoodName,
  portionLabel,
  type MealItem,
  type MealUnit,
  type PlannedMeal,
} from '@movivo/shared';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { fold } from '../planning/tasks/common';

export interface ShoppingRequest {
  days: number;
  everyOption: boolean;
}

interface Aisle {
  title: string;
  category: RegExp;
  food: RegExp;
  rawPerCooked: number;
  waste: number;
}

const OTHERS: Aisle = { title: 'Outros', category: /^/, food: /^/, rawPerCooked: 1, waste: 1 };
const AISLES: readonly Aisle[] = [
  {
    title: 'Carnes, peixes e ovos',
    category: /^(Carnes|Pescados|Ovos)/,
    food: /^(carne|frango|peixe|atum|sardinha|ovo|clara)\b/,
    rawPerCooked: 1.4,
    waste: 1,
  },
  {
    title: 'Grãos, pães e massas',
    category: /^(Cereais|Leguminosas)/,
    food: /^(arroz|feijao|macarrao|cuscuz|lentilha|grao|pao|aveia|tapioca|torrada|granola)\b/,
    rawPerCooked: 0.4,
    waste: 1,
  },
  {
    title: 'Leite e derivados',
    category: /^Leite/,
    food: /^(leite|queijo|iogurte|requeijao)\b/,
    rawPerCooked: 1,
    waste: 1,
  },
  { title: 'Frutas', category: /^Frutas/, food: /^$/, rawPerCooked: 1, waste: 1.3 },
  { title: 'Verduras e legumes', category: /^Verduras/, food: /^$/, rawPerCooked: 1, waste: 1.2 },
  OTHERS,
];

const COOKED = /\b(cozid|grelhad|assad|refogad|frit|ensopad)[oa]\b/;
const PREPARATION =
  /\s+(?:cru|crua|(?:cozid|grelhad|assad|refogad|frit|ensopad)[oa]|com sal)(?=\s|$)/gi;
const EGG = /^(ovo|clara de ovo)\b/;
const EGGS = { name: 'Ovo', unit: { singular: 'ovo', plural: 'ovos', grams: 50 } };
const BREWED = /^(cafe|cha)\b/;

interface Need {
  name: string;
  aisle: Aisle;
  grams: number;
  units: number;
  unit?: MealUnit;
}

function menuOf(meals: readonly PlannedMeal[], { days, everyOption }: ShoppingRequest): MealItem[] {
  return Array.from({ length: days }, (_, day) =>
    meals.flatMap(
      ({ options = [] }) => options[everyOption ? day % options.length : 0]?.items ?? [],
    ),
  ).flat();
}

function aisleOf(name: string, category: string): Aisle {
  return (
    AISLES.find((aisle) => aisle !== OTHERS && aisle.category.test(category)) ??
    AISLES.find((aisle) => aisle.food.test(name)) ??
    OTHERS
  );
}

function needsOf(items: readonly MealItem[], categories: ReadonlyMap<string, string>): Need[] {
  const needs = new Map<string, Need>();
  for (const item of items) {
    const label = normalizeFoodName(item.name);
    const plain = fold(label);
    const egg = EGG.test(plain);
    const name = egg ? EGGS.name : label.replace(PREPARATION, '');
    const aisle = aisleOf(plain, categories.get(item.foodId) ?? '');
    const need = needs.get(name) ?? { name, aisle, grams: 0, units: 0 };
    need.unit ??= egg ? EGGS.unit : item.unit;
    if (item.units) need.units += item.units;
    else need.grams += item.grams * aisle.waste * (COOKED.test(plain) ? aisle.rawPerCooked : 1);
    needs.set(name, need);
  }
  return [...needs.values()];
}

function amountLabel(grams: number, liquid: boolean): string {
  const step = grams < 100 ? 10 : grams < 1_000 ? 50 : 100;
  const amount = Math.ceil(grams / step) * step;
  if (amount < 1_000) return `${amount} ${liquid ? 'ml' : 'g'}`;
  return `${(amount / 1_000).toLocaleString('pt-BR')} ${liquid ? 'L' : 'kg'}`;
}

function lineOf({ name, unit, units, grams }: Need): string {
  if (BREWED.test(fold(name))) return `- ${name}`;
  if (unit) {
    const count = Math.ceil(units + grams / unit.grams);
    return `- ${portionLabel({ name, unit, units: count, grams: count * unit.grams })}`;
  }
  const product = name.charAt(0).toLocaleLowerCase('pt-BR') + name.slice(1);
  return `- ${amountLabel(grams, isLiquid(name))} de ${product}`;
}

export function shoppingListMessage(
  meals: readonly PlannedMeal[],
  categories: ReadonlyMap<string, string>,
  request: ShoppingRequest,
): string | null {
  const needs = needsOf(menuOf(meals, request), categories);
  if (needs.length === 0) return null;
  const { days, everyOption } = request;
  const sections = AISLES.flatMap((aisle) => {
    const lines = needs.filter((need) => need.aisle === aisle).map(lineOf);
    return lines.length > 0 ? [`*${aisle.title}*\n${lines.join('\n')}`] : [];
  });
  const scope = everyOption ? 'alternando as opções' : 'com a opção A';
  return [
    [
      `Lista de compras para ${days} ${days === 1 ? 'dia' : 'dias'}, ${scope} de cada refeição do seu plano:`,
      ...sections,
    ].join('\n\n'),
    'São quantidades do alimento cru, já com folga para casca e cozimento. Sal, alho, cebola e temperos ficam de fora. Se você come fora em algum dia, me diz quantos dias são em casa que eu refaço a conta.',
  ].join(WHATSAPP_BUBBLE_SEPARATOR);
}
