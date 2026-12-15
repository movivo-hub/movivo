import type { NutritionPlanStructure, PlannedMeal } from '@movivo/shared';

import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import type { RecipeOutput } from '../nutrition/recipe-task';
import { RECIPE_CLOSE_ENOUGH_NOTE } from './messages';

export interface Macros {
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export const RECIPE_ENERGY_TOLERANCE = 0.15;
export const RECIPE_PROTEIN_FLOOR = 0.85;
export const RECIPE_FAT_SLACK = 0.35;
const FAT_SLACK_MIN_G = 5;

const num = (n: number) => Math.round(n).toLocaleString('pt-BR');

const average = (values: readonly number[]) =>
  values.reduce((sum, value) => sum + value, 0) / values.length;

export function recipeTarget(
  meal: PlannedMeal,
  plan: Pick<NutritionPlanStructure, 'trainingDay' | 'restDay'>,
  energyKcal: number,
): Macros {
  const options = meal.options ?? [];
  const daily = (pick: (d: { carbsG: number; fatG: number }) => number) =>
    meal.energyShare * average([pick(plan.trainingDay), pick(plan.restDay)]);
  return {
    energyKcal: Math.round(energyKcal),
    proteinG: meal.proteinG,
    carbsG: Math.round(
      options.length > 0 ? average(options.map((o) => o.totals.carbsG)) : daily((d) => d.carbsG),
    ),
    fatG: Math.round(
      options.length > 0 ? average(options.map((o) => o.totals.fatG)) : daily((d) => d.fatG),
    ),
  };
}

const fatCeiling = (target: Macros) =>
  target.fatG + Math.max(FAT_SLACK_MIN_G, target.fatG * RECIPE_FAT_SLACK);

export function recipeGaps(portion: Macros, target: Macros): string[] {
  const gaps: string[] = [];
  const energyOff = (portion.energyKcal - target.energyKcal) / target.energyKcal;
  if (energyOff > RECIPE_ENERGY_TOLERANCE) gaps.push('energia acima do alvo: reduza as porções');
  if (energyOff < -RECIPE_ENERGY_TOLERANCE) {
    gaps.push('energia abaixo do alvo: aumente a base ou o acompanhamento');
  }
  if (portion.proteinG < target.proteinG * RECIPE_PROTEIN_FLOOR) {
    gaps.push('proteína abaixo do alvo: aumente a proteína do prato');
  }
  if (portion.fatG > fatCeiling(target)) {
    gaps.push('gordura acima do alvo: menos gordura de preparo, queijo ou corte mais magro');
  }
  return gaps;
}

export function recipeScore(portion: Macros, target: Macros): number {
  const energy = Math.abs(portion.energyKcal - target.energyKcal) / target.energyKcal;
  const protein = Math.max(0, target.proteinG - portion.proteinG) / Math.max(1, target.proteinG);
  const fat = Math.max(0, portion.fatG - target.fatG) / Math.max(1, target.fatG);
  return energy + protein + fat / 2;
}

export function macroLine(macros: Macros): string {
  return `${num(macros.energyKcal)} kcal · ${num(macros.proteinG)} g de proteína · ${num(macros.carbsG)} g de carboidrato · ${num(macros.fatG)} g de gordura`;
}

const roundGrams = (grams: number) => (grams >= 20 ? Math.round(grams / 5) * 5 : Math.round(grams));

const inSentence = (label: string) =>
  /^\p{Lu}\p{Ll}/u.test(label) ? label.charAt(0).toLowerCase() + label.slice(1) : label;

const servingsLabel = (n: number) => (n === 1 ? '1 porção' : `${n} porções`);

export function recipeReply(
  output: RecipeOutput,
  portion: Macros,
  target: Macros,
  mealLabel: string,
  gaps: readonly string[],
): string {
  const recipe = output.recipe;
  if (!recipe) return output.reply;
  const dish = recipe.ingredients.filter((item) => !item.side);
  const sides = recipe.ingredients.filter((item) => item.side);
  const lines = [
    `*${recipe.title}* (rende ${servingsLabel(recipe.servings)})`,
    '',
    recipe.servings === 1
      ? 'Ingredientes:'
      : `Ingredientes para ${servingsLabel(recipe.servings)}:`,
    ...dish.map(
      (item) => `- ${num(roundGrams(item.grams * recipe.servings))} g de ${inSentence(item.label)}`,
    ),
    ...(recipe.seasonings.length > 0
      ? [`Temperos à vontade: ${recipe.seasonings.join(', ')}`]
      : []),
    ...(sides.length > 0
      ? [
          '',
          'Para acompanhar cada porção:',
          ...sides.map((item) => `- ${num(roundGrams(item.grams))} g de ${inSentence(item.label)}`),
        ]
      : []),
    '',
    `Cada porção${sides.length > 0 ? ' com o acompanhamento' : ''}: ≈ ${macroLine(portion)}`,
    `${mealLabel} do seu plano: ≈ ${num(target.energyKcal)} kcal · ${num(target.proteinG)} g de proteína`,
    ...(gaps.length > 0 ? ['', RECIPE_CLOSE_ENOUGH_NOTE] : []),
  ];
  const steps = [
    `Modo de preparo (cerca de ${recipe.minutes} minutos):`,
    ...recipe.steps.map((step, index) => `${index + 1}. ${step.replace(/^\d+[.)]\s*/, '')}`),
  ];
  return [output.reply, lines.join('\n'), steps.join('\n')].join(WHATSAPP_BUBBLE_SEPARATOR);
}
