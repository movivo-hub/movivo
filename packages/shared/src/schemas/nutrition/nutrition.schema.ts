import { z } from 'zod';

import { energyStrategySchema } from '../student/goal.schema';

export const mealSlotSchema = z.enum([
  'BREAKFAST',
  'MORNING_SNACK',
  'LUNCH',
  'AFTERNOON_SNACK',
  'DINNER',
  'SUPPER',
  'PRE_WORKOUT',
  'POST_WORKOUT',
]);
export type MealSlot = z.infer<typeof mealSlotSchema>;

export const MEAL_SLOT_LABELS: Readonly<Record<MealSlot, string>> = {
  BREAKFAST: 'Café da manhã',
  MORNING_SNACK: 'Lanche da manhã',
  LUNCH: 'Almoço',
  AFTERNOON_SNACK: 'Lanche da tarde',
  DINNER: 'Jantar',
  SUPPER: 'Ceia',
  PRE_WORKOUT: 'Pré-treino',
  POST_WORKOUT: 'Pós-treino',
};

export const energyRangeSchema = z
  .object({ min: z.number().int().min(800).max(6_000), max: z.number().int().min(800).max(6_000) })
  .refine((r) => r.min <= r.max, { message: 'O mínimo não pode ser maior que o máximo.' });

export const dailyTargetsSchema = z.object({
  energyKcal: energyRangeSchema,
  proteinG: z.number().int().min(30).max(400),
  carbsG: z.number().int().min(20).max(1_000),
  fatG: z.number().int().min(20).max(300),
  fiberG: z.number().int().min(10).max(80),
  waterMl: z.number().int().min(1_000).max(8_000),
});
export type DailyTargets = z.infer<typeof dailyTargetsSchema>;

export const mealUnitSchema = z.object({
  singular: z.string().trim().min(1).max(30),
  plural: z.string().trim().min(1).max(30),
  grams: z.number().min(3).max(1_000),
});
export type MealUnit = z.infer<typeof mealUnitSchema>;

export const mealSwapSchema = z.object({
  foodId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  grams: z.number().int().min(1).max(1_500),
  unit: mealUnitSchema.optional(),
  units: z.number().min(0.25).max(100).optional(),
  energyKcal: z.number().int().min(0).max(5_000),
});
export type MealSwap = z.infer<typeof mealSwapSchema>;

export const mealItemSchema = z.object({
  foodId: z.string().trim().min(1).max(60),
  name: z.string().trim().min(1).max(120),
  grams: z.number().int().min(1).max(1_500),
  unit: mealUnitSchema.optional(),
  units: z.number().min(0.25).max(100).optional(),
  energyKcal: z.number().int().min(0).max(5_000),
  proteinG: z.number().min(0).max(500),
  carbsG: z.number().min(0).max(1_000),
  fatG: z.number().min(0).max(500),
  swaps: z.array(mealSwapSchema).max(3),
});
export type MealItem = z.infer<typeof mealItemSchema>;

export const mealTotalsSchema = z.object({
  energyKcal: z.number().int().min(0).max(8_000),
  proteinG: z.number().min(0).max(600),
  carbsG: z.number().min(0).max(1_500),
  fatG: z.number().min(0).max(600),
  fiberG: z.number().min(0).max(300),
});
export type MealTotals = z.infer<typeof mealTotalsSchema>;

export const mealOptionSchema = z.object({
  title: z.string().trim().min(1).max(80),
  items: z.array(mealItemSchema).min(1).max(8),
  totals: mealTotalsSchema,
  estimatedCostBrl: z.number().min(0).max(300),
});
export type MealOption = z.infer<typeof mealOptionSchema>;

export const plannedMealSchema = z.object({
  slot: mealSlotSchema,
  energyShare: z.number().min(0).max(1),
  proteinG: z.number().int().min(0).max(150),
  guidance: z.string().trim().min(1).max(300),
  examples: z.array(z.string().trim().min(1).max(200)).min(1).max(5),
  options: z.array(mealOptionSchema).min(1).max(3).optional(),
});
export type PlannedMeal = z.infer<typeof plannedMealSchema>;

export const freeMealOptionSchema = z.object({
  title: z.string().trim().min(1).max(40),
  description: z.string().trim().min(1).max(110),
  energyKcal: z.number().int().min(300).max(2_000),
  fitTip: z.string().trim().min(1).max(120),
});
export type FreeMealOption = z.infer<typeof freeMealOptionSchema>;

export const freeMealsSchema = z.object({
  perWeek: z.number().int().min(1).max(3),
  options: z.array(freeMealOptionSchema).length(3),
  guidance: z.string().trim().min(1).max(300),
});
export type FreeMeals = z.infer<typeof freeMealsSchema>;

const supplementSchema = z.object({
  name: z.string().trim().min(1).max(60),
  guidance: z.string().trim().min(1).max(200),
});

export const nutritionPlanBaseSchema = z.object({
  strategy: energyStrategySchema,
  summary: z.string().trim().min(1).max(600),
  trainingDay: dailyTargetsSchema,
  restDay: dailyTargetsSchema,
  restDayNote: z.string().trim().min(1).max(300).optional(),
  energyAdjustmentKcal: z.number().int().optional(),
  meals: z.array(plannedMealSchema).min(2).max(8),
  guidelines: z.array(z.string().trim().min(1).max(300)).min(1).max(10),
  supplements: z.array(supplementSchema).max(5),
  freeMeals: freeMealsSchema.optional(),
  estimatedDailyCostBrl: z.number().min(0).max(1_000).optional(),
});

export function mealEnergyIssue(plan: { meals: readonly { energyShare: number }[] }): boolean {
  const total = plan.meals.reduce((sum, meal) => sum + meal.energyShare, 0);
  return Math.abs(total - 1) > 0.05;
}

export const nutritionPlanStructureSchema = nutritionPlanBaseSchema.superRefine((plan, ctx) => {
  if (mealEnergyIssue(plan)) {
    ctx.addIssue({
      code: 'custom',
      path: ['meals'],
      message: 'A distribuição de energia entre as refeições precisa somar 100%.',
    });
  }
});
export type NutritionPlanStructure = z.infer<typeof nutritionPlanStructureSchema>;

export const nutrientsPer100gSchema = z.object({
  energyKcal: z.number().min(0).max(1_000),
  proteinG: z.number().min(0).max(100),
  carbsG: z.number().min(0).max(100),
  fatG: z.number().min(0).max(100),
  fiberG: z.number().min(0).max(100).nullable(),
  micros: z.record(z.string().regex(/^[a-z0-9_]+$/), z.number().min(0)),
});
export type NutrientsPer100g = z.infer<typeof nutrientsPer100gSchema>;

export const foodLogSourceSchema = z.enum(['TEXT', 'PHOTO', 'MANUAL', 'AUDIO']);
export type FoodLogSource = z.infer<typeof foodLogSourceSchema>;

export const FOOD_AI_ORIGIN = 'IA';
export const FOOD_AI_CATEGORY = 'Estimados pelo agente';

export const estimatedNutrientsSchema = z.object({
  energyKcal: z.number().min(0).max(950),
  proteinG: z.number().min(0).max(100),
  carbsG: z.number().min(0).max(100),
  fatG: z.number().min(0).max(100),
  fiberG: z.number().min(0).max(100),
});
export type EstimatedNutrients = z.infer<typeof estimatedNutrientsSchema>;

export const foodLogItemSchema = z.object({
  foodItemId: z.uuid().nullable(),
  label: z.string().trim().min(1).max(120),
  grams: z.number().min(1).max(3_000),
  portionSource: z.enum(['DECLARED', 'ESTIMATED', 'HOUSEHOLD_MEASURE']),
  estimatedPer100g: estimatedNutrientsSchema.optional(),
});
export type FoodLogItem = z.infer<typeof foodLogItemSchema>;

export const nutrientTotalsSchema = z.object({
  energyKcal: z.number().min(0),
  proteinG: z.number().min(0),
  carbsG: z.number().min(0),
  fatG: z.number().min(0),
  fiberG: z.number().min(0),
  micros: z.record(z.string(), z.number().min(0)),
  unmatchedItems: z.number().int().min(0),
  estimatedItems: z.number().int().min(0).optional(),
});
export type NutrientTotals = z.infer<typeof nutrientTotalsSchema>;
