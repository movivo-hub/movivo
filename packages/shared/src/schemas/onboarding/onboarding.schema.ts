import { z } from 'zod';

import {
  onboardingStep1Schema,
  onboardingStep3Schema,
  painAssessmentSchema,
} from '../anamnesis.schema';
import { measurementInputSchema } from '../body/body.schema';
import { mealSlotSchema } from '../nutrition/nutrition.schema';
import { declaredGoalSchema, muscleEmphasisRegionSchema } from '../student/goal.schema';
import {
  availabilityWindowSchema,
  externalSportPracticeSchema,
  lifeContextSchema,
  modalityExperienceSchema,
  trainingVenueSchema,
  VENUES_BY_MODALITY,
} from '../student/student-state.schema';
import { isUnnamedOtherSport } from '../training/modality.schema';

const freeText = (max: number) => z.string().trim().max(max).optional();

export const ONBOARDING_STEPS = 9;
export const onboardingStepNumberSchema = z.number().int().min(1).max(ONBOARDING_STEPS);
export type OnboardingStepNumber = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9;

export const onboardingFlowSchema = z.enum(['INITIAL', 'COMPLEMENTARY']);
export type OnboardingFlow = z.infer<typeof onboardingFlowSchema>;

export const onboardingGoalsStepSchema = z.object({
  goal: declaredGoalSchema.omit({ motivation: true }),
  motivation: freeText(300),
});
export type OnboardingGoalsStep = z.infer<typeof onboardingGoalsStepSchema>;

const externalSportInputSchema = externalSportPracticeSchema
  .refine((s) => !isUnnamedOtherSport(s.sport, s.label), {
    message: 'Informe qual é o esporte.',
    path: ['label'],
  })
  .refine((s) => !/\p{Cc}/u.test(s.label), {
    message: 'O nome do esporte não pode ter quebra de linha ou caracteres especiais de controle.',
    path: ['label'],
  });

const externalSportsSchema = z.array(externalSportInputSchema).max(3);

export const onboardingModalitiesStepSchema = z
  .object({
    modalities: z
      .array(
        modalityExperienceSchema
          .extend({ venue: trainingVenueSchema })
          .refine((m) => VENUES_BY_MODALITY[m.modality].includes(m.venue), {
            message: 'Escolha um local que sirva para essa modalidade.',
            path: ['venue'],
          }),
      )
      .min(1)
      .max(3),
    externalSports: externalSportsSchema.optional(),
  })
  .refine((v) => new Set(v.modalities.map((m) => m.modality)).size === v.modalities.length, {
    message: 'Cada modalidade aparece uma vez só.',
    path: ['modalities'],
  });
export type OnboardingModalitiesStep = z.infer<typeof onboardingModalitiesStepSchema>;

const distinctDays = (windows: readonly { weekday: string }[]) =>
  new Set(windows.map((w) => w.weekday)).size;

export const onboardingRoutineStepSchema = z
  .object({
    externalSports: externalSportsSchema.optional(),
    windows: z.array(availabilityWindowSchema).min(1).max(21),
    variesWeekly: z.boolean(),
    maxSessionsPerWeek: z.number().int().min(1).max(7).optional(),
    lifeContext: lifeContextSchema.pick({ sleepHoursTypical: true, stressLevel: true }),
  })
  .refine((v) => distinctDays(v.windows) === v.windows.length, {
    message: 'Cada dia aparece uma vez só.',
    path: ['windows'],
  })
  .refine(
    (v) => v.maxSessionsPerWeek === undefined || v.maxSessionsPerWeek <= distinctDays(v.windows),
    {
      message: 'Você escolheu mais treinos do que dias disponíveis.',
      path: ['maxSessionsPerWeek'],
    },
  );
export type OnboardingRoutineStep = z.infer<typeof onboardingRoutineStepSchema>;

export const priorityPreferenceSchema = z.enum(['MAX_RESULT', 'BALANCED', 'ENJOYMENT']);

export const onboardingPreferencesStepSchema = z.object({
  preferences: z.object({
    priority: priorityPreferenceSchema,
    muscleEmphasis: z.array(muscleEmphasisRegionSchema).max(2).default([]),
  }),
  trainingPreferences: freeText(500),
  dislikedExercises: freeText(500),
  conditions: freeText(500),
  medications: freeText(500),
  professionalGuidance: freeText(500),
});
export type OnboardingPreferencesStep = z.infer<typeof onboardingPreferencesStepSchema>;

export const onboardingPainStepSchema = z.object({ pain: painAssessmentSchema });
export type OnboardingPainStep = z.infer<typeof onboardingPainStepSchema>;

export const foodAllergySchema = z.object({
  allergen: z.string().trim().min(1).max(60),
  severity: z.enum(['INTOLERANCE', 'ALLERGY', 'SEVERE_ALLERGY']),
});
export type FoodAllergy = z.infer<typeof foodAllergySchema>;

export const onboardingNutritionStepSchema = z
  .object({
    cookingCapacity: lifeContextSchema.shape.cookingCapacity,
    mealsOutsideHomePerWeek: lifeContextSchema.shape.mealsOutsideHomePerWeek,
    foodBudgetMonthlyBrl: z.number().gt(0).max(1_000_000),
    mealsPerDay: z.number().int().min(1).max(8),
    usualMeals: z.array(mealSlotSchema).min(1).max(8),
    dietaryRestrictions: z
      .array(z.enum(['VEGETARIAN', 'VEGAN', 'LACTOSE_FREE', 'GLUTEN_FREE', 'HALAL', 'KOSHER']))
      .max(6),
    allergies: z.array(foodAllergySchema).max(10),
    supplements: z
      .array(
        z.enum(['CREATINE', 'WHEY', 'CAFFEINE', 'VITAMIN_D', 'OMEGA_3', 'MULTIVITAMIN', 'OTHER']),
      )
      .max(7),
    supplementOther: freeText(80),
    hunger: z.enum(['LOW', 'NORMAL', 'HIGH', 'VARIES']),
    likedFoods: freeText(300),
    dislikedFoods: freeText(300),
  })
  .refine((v) => !v.supplements.includes('OTHER') || Boolean(v.supplementOther), {
    message: 'Diga qual é o outro suplemento.',
    path: ['supplementOther'],
  });
export type OnboardingNutritionStep = z.infer<typeof onboardingNutritionStepSchema>;

export const onboardingBodyStepSchema = z.object({
  measurements: z.array(measurementInputSchema).max(12),
});
export type OnboardingBodyStep = z.infer<typeof onboardingBodyStepSchema>;

export const onboardingParqStepSchema = onboardingStep3Schema;
export type OnboardingParqStep = z.infer<typeof onboardingParqStepSchema>;

export const ONBOARDING_STEP_SCHEMAS = {
  1: onboardingStep1Schema,
  2: onboardingGoalsStepSchema,
  3: onboardingModalitiesStepSchema,
  4: onboardingRoutineStepSchema,
  5: onboardingPreferencesStepSchema,
  6: onboardingPainStepSchema,
  7: onboardingNutritionStepSchema,
  8: onboardingBodyStepSchema,
  9: onboardingParqStepSchema,
} as const satisfies Record<OnboardingStepNumber, z.ZodType>;

export const REQUIRED_ONBOARDING_STEPS: Readonly<
  Record<OnboardingFlow, readonly OnboardingStepNumber[]>
> = {
  INITIAL: [1, 2, 3, 4, 5, 6, 7, 9],
  COMPLEMENTARY: [2, 3, 4, 5, 6, 7, 9],
};
