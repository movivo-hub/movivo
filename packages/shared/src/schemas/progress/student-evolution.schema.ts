import { z } from 'zod';

const nullableNumber = z.number().nullable();

export const evolutionWeekSchema = z.object({
  weekStart: z.iso.date(),
  planned: z.number().int(),
  done: z.number().int(),
  missed: z.number().int(),
  plannedLoad: z.number(),
  realizedLoad: z.number(),
  avgRpe: nullableNumber,
  painReports: z.number().int(),
});
export type EvolutionWeek = z.infer<typeof evolutionWeekSchema>;

export const evolutionDaySchema = z.object({
  date: z.iso.date(),
  load: z.number(),
  energy: nullableNumber,
  sleep: nullableNumber,
  soreness: nullableNumber,
  mood: nullableNumber,
  stress: nullableNumber,
  readiness: nullableNumber,
});
export type EvolutionDay = z.infer<typeof evolutionDaySchema>;

export const evolutionNutritionDaySchema = z.object({
  date: z.iso.date(),
  meals: z.number().int(),
  energyKcal: z.number(),
  proteinG: z.number(),
  carbsG: z.number(),
  fatG: z.number(),
  waterMl: nullableNumber,
});
export type EvolutionNutritionDay = z.infer<typeof evolutionNutritionDaySchema>;

export const studentEvolutionSchema = z.object({
  asOf: z.iso.date(),
  weeks: z.array(evolutionWeekSchema),
  days: z.array(evolutionDaySchema),
  nutritionDays: z.array(evolutionNutritionDaySchema),
  load: z.object({
    weeklyLoad: z.number(),
    previousWeeklyLoad: z.number(),
    acwr: nullableNumber,
    monotony: nullableNumber,
    strain: nullableNumber,
    adherenceRatio: nullableNumber,
    readiness: z.object({
      score: nullableNumber,
      baseline: nullableNumber,
      delta: nullableNumber,
    }),
    risks: z.array(z.object({ kind: z.string(), detail: z.string() })),
  }),
  measurements: z.array(
    z.object({
      kind: z.string(),
      points: z.array(z.object({ date: z.iso.date(), value: z.number() })),
    }),
  ),
  strength: z.array(
    z.object({
      exerciseId: z.string(),
      points: z.array(
        z.object({
          date: z.iso.date(),
          topLoadKg: nullableNumber,
          repsAtTop: nullableNumber,
          tonnageKg: z.number(),
        }),
      ),
    }),
  ),
  pain: z.array(
    z.object({
      region: z.string(),
      reports: z.number().int(),
      maxIntensity: z.number(),
      lastOn: z.iso.date(),
    }),
  ),
  memory: z.array(z.object({ kind: z.string(), text: z.string(), importance: z.number().int() })),
  reassessments: z.array(
    z.object({
      cycleEndedOn: z.iso.date(),
      status: z.string(),
      submittedAt: z.string().nullable(),
    }),
  ),
});
export type StudentEvolution = z.infer<typeof studentEvolutionSchema>;
