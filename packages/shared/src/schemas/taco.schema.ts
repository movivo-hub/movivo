import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';
import { nutrientsPer100gSchema } from './nutrition/nutrition.schema';

export const MAX_TACO_CSV_CHARS = 1_500_000;

export const importTacoSchema = z.object({
  csv: z.string().min(50).max(MAX_TACO_CSV_CHARS),
  fileName: z.string().trim().min(1).max(200).optional(),
});
export type ImportTacoInput = z.infer<typeof importTacoSchema>;

export const tacoCatalogResponseSchema = z.object({
  data: z.object({
    tacoCount: z.number().int().nonnegative(),
    otherCount: z.number().int().nonnegative(),
    lastImportedAt: z.iso.datetime().nullable(),
    categories: z.array(z.object({ name: z.string(), count: z.number().int().positive() })),
    lastImport: z
      .object({ imported: z.number().int().nonnegative(), skipped: z.number().int().nonnegative() })
      .nullable(),
  }),
  meta: controlCenterMetaSchema,
});
export type TacoCatalogResponse = z.infer<typeof tacoCatalogResponseSchema>;

export const tacoFoodSchema = z.object({
  id: z.string().min(1),
  code: z.string().min(1).max(32),
  origin: z.string().min(1).max(32).nullable(),
  name: z.string().min(1).max(200),
  category: z.string().min(1).max(80),
  per100g: nutrientsPer100gSchema,
  editedByTeam: z.boolean().default(false),
});
export type TacoCatalogFood = z.infer<typeof tacoFoodSchema>;

export const tacoFoodInputSchema = z
  .object({
    name: z.string().trim().min(2).max(200),
    category: z.string().trim().min(2).max(80),
    per100g: z
      .object({
        energyKcal: z.number().min(0).max(950),
        proteinG: z.number().min(0).max(100),
        carbsG: z.number().min(0).max(100),
        fatG: z.number().min(0).max(100),
        fiberG: z.number().min(0).max(100).nullable(),
        micros: z.record(z.string().regex(/^[a-z0-9_]+$/), z.number().min(0).max(100_000)),
      })
      .refine((v) => v.proteinG + v.carbsG + v.fatG <= 105, {
        message: 'Proteína, carboidrato e lipídeos somam mais de 100 g em 100 g de alimento.',
        path: ['proteinG'],
      }),
  })
  .strict();
export type TacoFoodInput = z.infer<typeof tacoFoodInputSchema>;

export const tacoFoodsResponseSchema = z.object({
  data: z.object({ foods: z.array(tacoFoodSchema) }),
  meta: controlCenterMetaSchema,
});
export type TacoFoodsResponse = z.infer<typeof tacoFoodsResponseSchema>;
