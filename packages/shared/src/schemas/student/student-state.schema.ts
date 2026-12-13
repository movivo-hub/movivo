import { z } from 'zod';

import { weekdaySchema } from '../anamnesis.schema';
import {
  coachedModalitySchema,
  experienceLevelSchema,
  externalSportSchema,
  type CoachedModality,
} from '../training/modality.schema';
import { daySlotSchema } from '../training/plan.schema';

export const trainingVenueSchema = z.enum([
  'FULL_GYM',
  'CONDO_GYM',
  'HOME',
  'OUTDOOR',
  'TRACK',
  'HYROX_GYM',
]);
export type TrainingVenue = z.infer<typeof trainingVenueSchema>;

export const VENUES_BY_MODALITY: Readonly<
  Record<CoachedModality, readonly [TrainingVenue, ...TrainingVenue[]]>
> = {
  STRENGTH: ['FULL_GYM', 'CONDO_GYM', 'HOME', 'OUTDOOR'],
  RUNNING: ['OUTDOOR', 'TRACK', 'FULL_GYM', 'CONDO_GYM'],
  HYROX: ['HYROX_GYM', 'FULL_GYM', 'CONDO_GYM', 'HOME'],
};

export function defaultVenueOf(
  modality: CoachedModality,
  venues: readonly TrainingVenue[],
): TrainingVenue {
  const options = VENUES_BY_MODALITY[modality];
  return options.find((venue) => venues.includes(venue)) ?? options[0];
}

export const modalityExperienceSchema = z.object({
  modality: coachedModalitySchema,
  level: experienceLevelSchema,
  venue: trainingVenueSchema.optional(),
  monthsPracticing: z.number().int().min(0).max(600).optional(),
  weeklyKm: z.number().min(0).max(300).optional(),
  recent5kSeconds: z.number().int().min(600).max(7_200).optional(),
  hyroxRaces: z.number().int().min(0).max(100).optional(),
  hyroxBestSeconds: z.number().int().min(2_400).max(14_400).optional(),
  wantsToStart: z.boolean(),
});
export type ModalityExperience = z.infer<typeof modalityExperienceSchema>;

export const externalSportPracticeSchema = z.object({
  sport: externalSportSchema,
  label: z.string().trim().min(1).max(80),
  sessionsPerWeek: z.number().int().min(1).max(14),
  minutesPerSession: z.number().int().min(10).max(600),
  typicalRpe: z.number().min(0).max(10),
  fixedDays: z.array(weekdaySchema).max(7),
});
export type ExternalSportPractice = z.infer<typeof externalSportPracticeSchema>;

export const lifeContextSchema = z.object({
  occupationRhythm: z.enum(['REGULAR', 'SHIFTS', 'TRAVELS_OFTEN', 'IRREGULAR']).optional(),
  cookingCapacity: z.enum(['NONE', 'BASIC', 'GOOD']),
  mealsOutsideHomePerWeek: z.number().int().min(0).max(21),
  foodBudgetMonthlyBrl: z.number().min(0).max(1_000_000).optional(),
  sleepHoursTypical: z.number().min(3).max(12).optional(),
  stressLevel: z.enum(['LOW', 'MODERATE', 'HIGH']).optional(),
});
export type LifeContext = z.infer<typeof lifeContextSchema>;

export const studentProfileSchema = z.object({
  birthDate: z.iso.date(),
  heightCm: z.number().int().min(120).max(230),
  modalities: z.array(modalityExperienceSchema).min(1).max(3),
  externalSports: z.array(externalSportPracticeSchema).max(3),
  venues: z.array(trainingVenueSchema).min(1).max(7),
  lifeContext: lifeContextSchema,
});
export type StudentProfile = z.infer<typeof studentProfileSchema>;

export const availabilityWindowSchema = z.object({
  weekday: weekdaySchema,
  slot: daySlotSchema,
  maxMinutes: z.number().int().min(10).max(300),
});
export type AvailabilityWindow = z.infer<typeof availabilityWindowSchema>;

export const constraintSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('AVAILABILITY'),
    windows: z.array(availabilityWindowSchema).min(1).max(21),
    variesWeekly: z.boolean(),
    maxSessionsPerWeek: z.number().int().min(1).max(14),
  }),
  z.object({
    kind: z.literal('AVAILABILITY_OVERRIDE'),
    weekStart: z.iso.date(),
    windows: z.array(availabilityWindowSchema).max(21),
  }),
  z.object({
    kind: z.literal('EQUIPMENT'),
    available: z.array(z.string().trim().min(1).max(40)).max(60),
  }),
  z.object({
    kind: z.literal('DIETARY_RESTRICTION'),
    restriction: z.enum([
      'VEGETARIAN',
      'VEGAN',
      'LACTOSE_FREE',
      'GLUTEN_FREE',
      'HALAL',
      'KOSHER',
      'OTHER',
    ]),
    description: z.string().trim().max(200).optional(),
  }),
]);
export type StudentConstraint = z.infer<typeof constraintSchema>;
export type ConstraintKind = StudentConstraint['kind'];
export const constraintKindSchema = z.enum([
  'AVAILABILITY',
  'AVAILABILITY_OVERRIDE',
  'EQUIPMENT',
  'DIETARY_RESTRICTION',
]);

export const preferenceStrengthSchema = z.enum(['REQUIRED', 'STRONG', 'FLEXIBLE', 'HYPOTHESIS']);
export type PreferenceStrength = z.infer<typeof preferenceStrengthSchema>;

export const informationOriginSchema = z.enum(['DECLARED', 'OBSERVED', 'INFERRED']);
export type InformationOrigin = z.infer<typeof informationOriginSchema>;

export const preferenceDomainSchema = z.enum([
  'TRAINING_STRUCTURE',
  'EXERCISE',
  'SESSION_LENGTH',
  'EFFORT',
  'SCHEDULE',
  'FOOD',
  'COMMUNICATION',
]);
export type PreferenceDomain = z.infer<typeof preferenceDomainSchema>;

export const preferenceSchema = z
  .object({
    domain: preferenceDomainSchema,
    key: z.string().trim().min(1).max(80),
    value: z.union([z.literal('LIKES'), z.literal('DISLIKES'), z.string().max(80), z.number()]),
    strength: preferenceStrengthSchema,
    origin: informationOriginSchema,
    confidence: z.number().int().min(0).max(100),
  })
  .refine((p) => !(p.origin === 'INFERRED' && p.strength === 'REQUIRED'), {
    message: 'Preferência inferida não pode ser obrigatória sem confirmação do aluno.',
    path: ['strength'],
  });
export type StudentPreference = z.infer<typeof preferenceSchema>;

export const observationSchema = z.object({
  domain: z.enum(['ADHERENCE', 'TRAINING', 'NUTRITION', 'BODY', 'RECOVERY', 'BEHAVIOR']),
  kind: z.string().trim().min(1).max(60),
  statement: z.string().trim().min(1).max(300),
  data: z.record(z.string(), z.unknown()),
});
export type StudentObservation = z.infer<typeof observationSchema>;

export const healthRecordKindSchema = z.enum([
  'PARQ',
  'CONDITION',
  'INJURY',
  'PAIN',
  'MEDICATION',
  'SURGERY',
  'PREGNANCY',
  'EATING_DISORDER_HISTORY',
  'PROFESSIONAL_GUIDANCE',
  'FOOD_ALLERGY',
  'NOTES',
  'MENSTRUAL_CYCLE',
  'EXAM',
]);
export type HealthRecordKind = z.infer<typeof healthRecordKindSchema>;

export const healthRecordPayloadSchema = z.object({
  summary: z.string().trim().min(1).max(500),
  region: z.string().trim().max(40).optional(),
  movementTags: z.array(z.string().trim().min(1).max(40)).max(20).optional(),
  guidance: z.string().trim().max(500).optional(),
  onDate: z.iso.date().optional(),
  followUp: z.object({ intensity: z.int().min(0).max(10), on: z.iso.date() }).optional(),
});
export type HealthRecordPayload = z.infer<typeof healthRecordPayloadSchema>;
