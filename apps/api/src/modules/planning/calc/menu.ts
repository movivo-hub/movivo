import { z } from 'zod';

import {
  FOOD_AI_CATEGORY,
  mealSlotSchema,
  mealUnitSchema,
  normalizeFoodName,
  type MealItem,
  type MealOption,
  type MealSwap,
  type MealTotals,
  type MealUnit,
} from '@movivo/shared';

import { fold } from '../tasks/common';
import { allergenInName } from './allergens';
import { FORBIDDEN_FOODS, mentions } from './food-rules';
import { fitPortions } from './portion-fit';

export const foodCandidateSchema = z.object({
  id: z.string().min(1).max(60),
  name: z.string().min(1).max(120),
  category: z.string().max(80),
  energyKcal: z.number().min(0).max(1_000),
  proteinG: z.number().min(0).max(100),
  carbsG: z.number().min(0).max(100),
  fatG: z.number().min(0).max(100),
  fiberG: z.number().min(0).max(100),
});
export type FoodCandidate = z.infer<typeof foodCandidateSchema>;

export interface FoodRow {
  id: string;
  name: string;
  category: string;
  per100g: {
    energyKcal: number;
    proteinG: number;
    carbsG: number;
    fatG: number;
    fiberG: number | null;
  };
}

const EXCLUDED_CATEGORIES = new Set([
  FOOD_AI_CATEGORY,
  'Bebidas (alcoólicas e não alcoólicas)',
  'Produtos açucarados',
  'Miscelâneas',
  'Outros alimentos industrializados',
  'Alimentos preparados',
]);
const COOKED_ONLY = [
  'Cereais e derivados',
  'Carnes e derivados',
  'Pescados',
  'Leguminosas',
  'Ovos',
];
const PROCESSED = [
  'linguica',
  'salsicha',
  'mortadela',
  'presunto',
  'bacon',
  'hamburguer',
  'empanado',
  'nugget',
  'apresuntado',
  'salame',
  'defumad',
  'toucinho',
  'paio',
  'chouric',
  'carne seca',
  'charque',
  'miojo',
  'macarrao instantaneo',
  'coxinha',
  'empada',
  'pastel',
  'torta',
  'bolo',
  'biscoito',
  'bolacha',
  'pacoca',
  'pe-de-moleque',
  'doce',
  'curau',
  'condensado',
  'sorvete',
  'chocolate',
  'goiabada',
  'geleia',
  'molho',
  'extrato',
  'pure',
  'milanesa',
  'frit',
  'dende',
  'creme de leite',
  'instantaneo',
  'coracao',
  'farinha, de arroz',
];
const RAW_OK = /^(aveia|granola|quinoa)/;
const READY = /, (cozid|assad|grelhad)/;
const RAW_TUBER = /(mandioca|inhame|batata|abobora|chuchu|vagem)[^,]*, cru/;
const POWDER = /(,|\bem) po$|, po,/;
const STAPLES = [
  'frango',
  'peito',
  'coxa',
  'patinho',
  'alcatra',
  'acem',
  'coxao',
  'musculo',
  'carne, moida',
  'lombo',
  'ovo',
  'atum',
  'sardinha',
  'tilapia',
  'merluza',
  'salmao',
  'pescada',
  'arroz',
  'feijao',
  'pao',
  'macarrao',
  'batata',
  'mandioca',
  'aipim',
  'inhame',
  'banana',
  'maca',
  'laranja',
  'mamao',
  'abacaxi',
  'melancia',
  'manga',
  'uva',
  'morango',
  'leite',
  'iogurte',
  'queijo',
  'ricota',
  'requeijao',
  'aveia',
  'tapioca',
  'cuscuz',
  'milho',
  'lentilha',
  'grao-de-bico',
  'ervilha',
  'soja',
  'brocolis',
  'cenoura',
  'tomate',
  'alface',
  'couve',
  'abobora',
  'abobrinha',
  'pepino',
  'beterraba',
  'chuchu',
  'espinafre',
  'azeite',
  'castanha',
  'amendoim',
  'pera',
  'goiaba',
  'melao',
  'tangerina',
  'mexerica',
  'abacate',
  'ameixa',
  'pessego',
  'kiwi',
  'couve-flor',
  'repolho',
  'rucula',
  'agriao',
  'vagem',
  'pimentao',
  'berinjela',
  'porco, lombo',
  'queijo, minas',
  'queijo, cottage',
  'tofu',
  'linhaca',
  'noz',
  'castanha',
  'azeite, de oliva',
];

const MIN_PER_CATEGORY = 6;

const CATEGORY_CAP: ReadonlyArray<[string, number]> = [
  ['Cereais e derivados', 26],
  ['Carnes e derivados', 24],
  ['Pescados', 12],
  ['Leguminosas', 12],
  ['Leite e derivados', 12],
  ['Frutas e derivados', 22],
  ['Verduras, hortaliças e derivados', 34],
  ['Ovos e derivados', 4],
  ['Nozes e sementes', 8],
  ['Gorduras e óleos', 4],
];

export function cleanFoodName(name: string): string {
  return normalizeFoodName(name);
}

const FILLER_WORDS: ReadonlySet<string> = new Set([
  'que',
  'com',
  'sem',
  'tudo',
  'nada',
  'nao',
  'nem',
  'mas',
  'por',
  'para',
  'pra',
  'pro',
  'dos',
  'das',
  'uns',
  'uma',
  'umas',
  'meu',
  'minha',
  'muito',
  'muita',
  'pouco',
  'pouca',
  'mais',
  'menos',
  'bem',
  'tipo',
  'tipos',
  'qualquer',
  'nenhum',
  'nenhuma',
  'todo',
  'toda',
  'todos',
  'todas',
  'coisa',
  'coisas',
  'comida',
  'comidas',
  'alimento',
  'alimentos',
  'gosto',
  'gosta',
  'gostar',
  'evito',
  'evita',
  'evitar',
  'como',
  'comer',
  'odeio',
  'detesto',
  'suporto',
  'tolero',
  'adoro',
  'amo',
  'prefiro',
  'quando',
  'esta',
  'estao',
  'cru',
  'crua',
  'cozido',
  'cozida',
  'frito',
  'frita',
]);

export function singular(word: string): string {
  if (word.length <= 3) return word;
  if (/(oes|aes)$/.test(word)) return `${word.slice(0, -3)}ao`;
  if (/(ais|eis|ois|uis)$/.test(word) && word.length > 4) return `${word.slice(0, -2)}l`;
  if (/ns$/.test(word)) return `${word.slice(0, -2)}m`;
  if (/([aeiou]res|zes)$/.test(word) && word.length > 4) return word.slice(0, -2);
  if (/s$/.test(word) && !/ss$/.test(word)) return word.slice(0, -1);
  return word;
}

export function tokensOf(text: string | null | undefined): string[] {
  if (!text) return [];
  const tokens = fold(text)
    .split(/[^a-z]+/)
    .filter((token) => token.length >= 3 && !FILLER_WORDS.has(token))
    .map(singular)
    .filter((token) => token.length >= 3 && !FILLER_WORDS.has(token));
  return [...new Set(tokens)];
}

export interface CandidateFilter {
  dietaryRestrictions: readonly string[];
  allergenTerms: readonly string[];
  likedFoods?: string | null;
  dislikedFoods?: string | null;
}

export function selectFoodCandidates(
  rows: readonly FoodRow[],
  filter: CandidateFilter,
): FoodCandidate[] {
  const disliked = tokensOf(filter.dislikedFoods);
  const liked = tokensOf(filter.likedFoods);
  const forbidden = filter.dietaryRestrictions.flatMap((r) => FORBIDDEN_FOODS[r] ?? []);
  const hasAllergen = allergenInName(filter.allergenTerms);
  const scored: Array<{ food: FoodCandidate; score: number; category: string }> = [];
  for (const row of rows) {
    if (EXCLUDED_CATEGORIES.has(row.category)) continue;
    const name = fold(row.name);
    if (PROCESSED.some((term) => name.includes(term)) || POWDER.test(name)) continue;
    if (
      COOKED_ONLY.some((c) => row.category.startsWith(c)) &&
      /\bcru[a-z]*\b/.test(name) &&
      !RAW_OK.test(name)
    ) {
      continue;
    }
    if (RAW_TUBER.test(name)) continue;
    if (hasAllergen(row.name)) continue;
    if (forbidden.some((term) => mentions(row.name, term))) continue;
    if (disliked.some((token) => name.includes(token))) continue;
    if (row.per100g.energyKcal <= 0) continue;
    const score =
      (liked.some((token) => name.includes(token)) ? 2 : 0) +
      (STAPLES.some((term) => name.includes(term)) ? 1 : 0) +
      (READY.test(name) && !row.category.startsWith('Frutas') ? 0.5 : 0);
    scored.push({
      score,
      category: row.category,
      food: {
        id: row.id,
        name: cleanFoodName(row.name),
        category: row.category,
        energyKcal: Math.round(row.per100g.energyKcal),
        proteinG: round1(row.per100g.proteinG),
        carbsG: round1(row.per100g.carbsG),
        fatG: round1(row.per100g.fatG),
        fiberG: round1(row.per100g.fiberG ?? 0),
      },
    });
  }
  const picked: FoodCandidate[] = [];
  for (const [category, cap] of CATEGORY_CAP) {
    const ranked = scored
      .filter((s) => s.category.startsWith(category))
      .sort((a, b) => b.score - a.score || a.food.name.length - b.food.name.length);
    const common = ranked.filter((s) => s.score > 0);
    const chosen = common.length >= MIN_PER_CATEGORY ? common : ranked;
    picked.push(...chosen.slice(0, cap).map((s) => s.food));
  }
  return picked;
}

export type FoodGroup =
  'STARCH' | 'LEGUME' | 'PROTEIN' | 'DAIRY' | 'FRUIT' | 'VEG' | 'FAT' | 'OTHER';

export function groupOf(food: FoodCandidate): FoodGroup {
  const category = food.category;
  if (category.startsWith('Cereais')) return 'STARCH';
  if (category.startsWith('Leguminosas')) return 'LEGUME';
  if (
    category.startsWith('Carnes') ||
    category.startsWith('Pescados') ||
    category.startsWith('Ovos')
  ) {
    return 'PROTEIN';
  }
  if (category.startsWith('Leite')) return 'DAIRY';
  if (category.startsWith('Frutas')) return 'FRUIT';
  if (category.startsWith('Nozes') || category.startsWith('Gorduras')) return 'FAT';
  if (category.startsWith('Verduras')) {
    return food.energyKcal >= 45 && food.carbsG * 4 >= food.energyKcal * 0.7 ? 'STARCH' : 'VEG';
  }
  return 'OTHER';
}

export const draftUnitSchema = mealUnitSchema;

export const draftSwapSchema = z.object({
  foodId: z.string().min(1).max(60),
  unit: draftUnitSchema.optional(),
});
export type DraftSwap = z.infer<typeof draftSwapSchema>;

export const draftItemSchema = z.object({
  foodId: z.string().min(1).max(60),
  grams: z.number().min(5).max(1_500),
  unit: draftUnitSchema.optional(),
  swaps: z.array(draftSwapSchema).max(3),
});

export const draftOptionSchema = z.object({
  title: z.string().trim().min(1).max(80),
  estimatedCostBrl: z.number().min(0.3).max(200),
  items: z.array(draftItemSchema).min(1).max(8),
});
export type DraftOption = z.infer<typeof draftOptionSchema>;

export const draftMealSchema = z.object({
  slot: mealSlotSchema,
  energyShare: z.number().min(0).max(1),
  proteinG: z.number().int().min(0).max(150),
  guidance: z.string().trim().min(1).max(300),
  options: z.array(draftOptionSchema).min(2).max(3).optional(),
});
export type DraftMeal = z.infer<typeof draftMealSchema>;

export const ENERGY_TOLERANCE = 0.12;
export const PROTEIN_TOLERANCE = { min: 0.8, max: 1.35 };
export const SWAP_VOLUME = { min: 0.3, max: 3.5 };
export const MAX_SWAP_GRAMS = 600;
export const COST_PER_1000_KCAL = { min: 1.5, max: 40 };

const round1 = (value: number) => Math.round(value * 10) / 10;
const roundTo = (value: number, step: number) => Math.round(value / step) * step;

const NOT_COUNTABLE = /colher|concha|x[ií]cara|copo|punhado|por[cç][aã]o|pitada|fio\b|scoop|dose/i;

export function countableUnit(unit: MealUnit | undefined): MealUnit | undefined {
  return unit && !NOT_COUNTABLE.test(unit.singular) ? unit : undefined;
}

const LIQUID =
  /^(leite(?!,? (condensado|em p[oó]))|bebida|suco|[aá]gua|caldo|vitamina|refresco|caf[eé]|ch[aá])\b/i;
export function isLiquid(name: string): boolean {
  return LIQUID.test(name.trim());
}

function snap(grams: number, unit: MealUnit | undefined): { grams: number; units?: number } {
  if (unit) {
    const units = Math.max(1, Math.round(grams / unit.grams));
    return { grams: Math.round(units * unit.grams), units };
  }
  const step = grams < 20 ? 1 : 5;
  return { grams: Math.max(step, roundTo(grams, step)) };
}

function nutrients(food: FoodCandidate, grams: number) {
  const factor = grams / 100;
  return {
    energyKcal: food.energyKcal * factor,
    proteinG: food.proteinG * factor,
    carbsG: food.carbsG * factor,
    fatG: food.fatG * factor,
    fiberG: food.fiberG * factor,
  };
}

export function sumTotals(
  items: ReadonlyArray<{ energyKcal: number; proteinG: number; carbsG: number; fatG: number }>,
  fiberG: number,
): MealTotals {
  return {
    energyKcal: Math.round(items.reduce((s, i) => s + i.energyKcal, 0)),
    proteinG: round1(items.reduce((s, i) => s + i.proteinG, 0)),
    carbsG: round1(items.reduce((s, i) => s + i.carbsG, 0)),
    fatG: round1(items.reduce((s, i) => s + i.fatG, 0)),
    fiberG: round1(fiberG),
  };
}

export interface MealTarget {
  energyKcal: number;
  proteinG: number;
}

export interface BuiltOption {
  option: MealOption;
  issues: string[];
  notices: string[];
}

type SwapResult = { swap: MealSwap } | { problem: string };

function buildSwap(
  item: MealItem,
  itemFood: FoodCandidate,
  draft: DraftSwap,
  foods: ReadonlyMap<string, FoodCandidate>,
  path: string,
): SwapResult {
  const food = foods.get(draft.foodId);
  if (!food) {
    return { problem: `${path}: o alimento "${draft.foodId}" não está na lista permitida` };
  }
  if (food.id === itemFood.id || groupOf(food) !== groupOf(itemFood)) {
    return {
      problem: `${path}: "${food.name}" não é uma troca equivalente de "${itemFood.name}" (use o mesmo grupo de alimento)`,
    };
  }
  const raw = (item.energyKcal / food.energyKcal) * 100;
  const unit = countableUnit(draft.unit);
  const snapped = snap(raw, unit);
  if (
    snapped.grams > MAX_SWAP_GRAMS ||
    snapped.grams > item.grams * SWAP_VOLUME.max ||
    snapped.grams < item.grams * SWAP_VOLUME.min
  ) {
    return {
      problem: `${path}: "${food.name}" pediria ${snapped.grams} g para igualar a energia de ${item.grams} g de "${itemFood.name}"; escolha uma troca de densidade parecida`,
    };
  }
  return {
    swap: {
      foodId: food.id,
      name: food.name,
      grams: snapped.grams,
      ...(unit ? { unit, units: snapped.units } : {}),
      energyKcal: Math.round(nutrients(food, snapped.grams).energyKcal),
    },
  };
}

export function buildOption(
  draft: DraftOption,
  target: MealTarget,
  foods: ReadonlyMap<string, FoodCandidate>,
  path: string,
  fit = true,
): BuiltOption {
  const issues: string[] = [];
  const notices: string[] = [];
  const known = draft.items.flatMap((item) => {
    const food = foods.get(item.foodId);
    if (!food) {
      issues.push(`${path}: o alimento "${item.foodId}" não está na lista permitida`);
      return [];
    }
    return [{ item, food }];
  });
  const portions = fit
    ? fitPortions(
        known.map(({ item, food }) => ({ grams: item.grams, food })),
        target,
      )
    : null;
  if (portions && !portions.reached) {
    const rawKcal = known.reduce(
      (s, { item, food }) => s + nutrients(food, item.grams).energyKcal,
      0,
    );
    issues.push(
      `${path}: as quantidades somam ~${Math.round(rawKcal)} kcal e a refeição pede ~${Math.round(target.energyKcal)} kcal com ~${Math.round(target.proteinG)} g de proteína; ajuste as proporções entre a fonte de proteína e o resto do prato`,
    );
  }

  const items: MealItem[] = [];
  let fiber = 0;
  for (const [index, { item, food }] of known.entries()) {
    const unit = countableUnit(item.unit);
    const factor = portions?.factors[index] ?? 1;
    const snapped = snap(item.grams * factor, unit);
    const grams = fit ? snapped.grams : Math.round(item.grams);
    const n = nutrients(food, grams);
    fiber += n.fiberG;
    const built: MealItem = {
      foodId: food.id,
      name: food.name,
      grams,
      ...(unit ? { unit, units: fit ? snapped.units : round1(grams / unit.grams) } : {}),
      energyKcal: Math.round(n.energyKcal),
      proteinG: round1(n.proteinG),
      carbsG: round1(n.carbsG),
      fatG: round1(n.fatG),
      swaps: [],
    };
    built.swaps = item.swaps.flatMap((swap, i) => {
      const made = buildSwap(built, food, swap, foods, `${path}.items.${items.length}.swaps.${i}`);
      if ('swap' in made) return [made.swap];
      if (fit) notices.push(`${made.problem} (troca descartada)`);
      else issues.push(made.problem);
      return [];
    });
    items.push(built);
  }

  const totals = sumTotals(items, fiber);
  const option: MealOption = {
    title: draft.title,
    items,
    totals,
    estimatedCostBrl: Math.round(draft.estimatedCostBrl * 100) / 100,
  };
  if (fit && items.length > 0) {
    const deviation = Math.abs(totals.energyKcal - target.energyKcal) / target.energyKcal;
    if (deviation > ENERGY_TOLERANCE) {
      issues.push(
        `${path}: depois de arredondar as quantidades a opção tem ${totals.energyKcal} kcal; a meta é ~${Math.round(target.energyKcal)} kcal`,
      );
    }
    if (target.proteinG > 0) {
      const ratio = totals.proteinG / target.proteinG;
      if (ratio < PROTEIN_TOLERANCE.min || ratio > PROTEIN_TOLERANCE.max) {
        issues.push(
          `${path}: a opção tem ${totals.proteinG} g de proteína e a meta da refeição é ${target.proteinG} g; troque ou ajuste as fontes de proteína`,
        );
      }
    }
    const perThousand = (draft.estimatedCostBrl / Math.max(totals.energyKcal, 1)) * 1_000;
    if (perThousand < COST_PER_1000_KCAL.min || perThousand > COST_PER_1000_KCAL.max) {
      issues.push(
        `${path}: o custo estimado de R$ ${draft.estimatedCostBrl.toFixed(2)} não é plausível para ${totals.energyKcal} kcal de comida`,
      );
    }
  }
  return { option, issues, notices };
}

export function mealTarget(
  meal: { energyShare: number; proteinG: number },
  days: {
    trainingDay: { energyKcal: { min: number; max: number } };
    restDay: { energyKcal: { min: number; max: number } };
  },
): MealTarget {
  const mean =
    (days.trainingDay.energyKcal.min +
      days.trainingDay.energyKcal.max +
      days.restDay.energyKcal.min +
      days.restDay.energyKcal.max) /
    4;
  return { energyKcal: meal.energyShare * mean, proteinG: meal.proteinG };
}

export function dailyCost(
  meals: ReadonlyArray<{ options?: ReadonlyArray<{ estimatedCostBrl: number }> }>,
): number {
  return meals.reduce((sum, meal) => {
    const options = meal.options ?? [];
    if (options.length === 0) return sum;
    return sum + options.reduce((s, o) => s + o.estimatedCostBrl, 0) / options.length;
  }, 0);
}

export function foodNamesOf(
  meal: DraftMeal,
  foods: ReadonlyMap<string, FoodCandidate>,
): Array<{ path: string; name: string }> {
  const names: Array<{ path: string; name: string }> = [];
  (meal.options ?? []).forEach((option, oi) =>
    option.items.forEach((item, ii) => {
      const food = foods.get(item.foodId);
      if (food) names.push({ path: `options.${oi}.items.${ii}`, name: food.name });
      item.swaps.forEach((swap, si) => {
        const swapFood = foods.get(swap.foodId);
        if (swapFood)
          names.push({ path: `options.${oi}.items.${ii}.swaps.${si}`, name: swapFood.name });
      });
    }),
  );
  return names;
}

export function rescaleOption(option: MealOption, factor: number): MealOption {
  const scaleItem = <T extends MealItem | MealSwap>(entry: T): T => {
    const grams = entry.unit
      ? Math.round(
          Math.max(1, Math.round((entry.grams * factor) / entry.unit.grams)) * entry.unit.grams,
        )
      : Math.max(1, roundTo(entry.grams * factor, entry.grams * factor < 20 ? 1 : 5));
    const ratio = grams / entry.grams;
    return {
      ...entry,
      grams,
      ...(entry.unit ? { units: Math.round(grams / entry.unit.grams) } : {}),
      energyKcal: Math.round(entry.energyKcal * ratio),
    };
  };
  const items = option.items.map((item): MealItem => {
    const scaled = scaleItem(item);
    const ratio = scaled.grams / item.grams;
    return {
      ...scaled,
      proteinG: round1(item.proteinG * ratio),
      carbsG: round1(item.carbsG * ratio),
      fatG: round1(item.fatG * ratio),
      swaps: item.swaps.map(scaleItem),
    };
  });
  const fiber =
    option.totals.fiberG *
    (items.reduce((s, i) => s + i.grams, 0) /
      Math.max(
        option.items.reduce((s, i) => s + i.grams, 0),
        1,
      ));
  return { ...option, items, totals: sumTotals(items, fiber) };
}

export function quantityLabel(entry: {
  grams: number;
  name?: string;
  unit?: { singular: string; plural: string };
  units?: number;
}): string {
  if (entry.unit && entry.units && Number.isInteger(entry.units)) {
    return `${entry.units} ${entry.units === 1 ? entry.unit.singular : entry.unit.plural}`;
  }
  if (entry.name && isLiquid(entry.name)) return `${entry.grams} ml`;
  return `${entry.grams} g`;
}
