import { z } from 'zod';

import { weekdaySchema } from '../anamnesis.schema';
import {
  photoAngleSchema,
  physiqueMuscleRegionSchema,
  physiqueMuscleStatusSchema,
  postureRegionSchema,
} from '../body/body.schema';
import { photoAssessmentPostureDegreeSchema } from '../body/photo-assessment-audit.schema';
import { goalMilestoneSchema, goalStrategySchema } from '../student/goal.schema';
import { nutritionPlanStructureSchema } from '../nutrition/nutrition.schema';
import {
  daySlotSchema,
  scheduledSessionStatusSchema,
  trainingPlanStructureSchema,
} from '../training/plan.schema';
import { sessionModalitySchema } from '../training/modality.schema';

const bodyFatRangeSchema = z.object({ min: z.number(), max: z.number() });

export const planPhysiqueSchema = z.object({
  assessedOn: z.iso.date(),
  confidence: z.enum(['LOW', 'MEDIUM']),
  bodyFatRange: bodyFatRangeSchema.nullable(),
  previous: z
    .object({ assessedOn: z.iso.date(), bodyFatRange: bodyFatRangeSchema.nullable() })
    .nullable(),
  muscleGroups: z.array(
    z.object({
      region: physiqueMuscleRegionSchema,
      status: physiqueMuscleStatusSchema,
      note: z.string(),
    }),
  ),
  posture: z.array(
    z.object({
      region: postureRegionSchema,
      finding: z.string(),
      degree: photoAssessmentPostureDegreeSchema,
      seenIn: z.array(photoAngleSchema),
    }),
  ),
  symmetry: z.string().nullable(),
  strengths: z.array(z.string()),
  photoCount: z.number().int().nonnegative(),
  comparisonSummary: z.string().nullable(),
  limitations: z.array(z.string()),
});
export type PlanPhysique = z.infer<typeof planPhysiqueSchema>;

export const planStudentSchema = z.object({
  fullName: z.string().nullable(),
  ageYears: z.number().int().nullable(),
  initialWeightKg: z.number().nullable(),
  heightCm: z.number().nullable(),
  biologicalSex: z.enum(['MALE', 'FEMALE']).nullable(),
});
export type PlanStudent = z.infer<typeof planStudentSchema>;

export const planReadSchema = z.object({
  firstName: z.string().nullable(),
  student: planStudentSchema.nullable().default(null),
  strategy: goalStrategySchema.nullable(),
  milestones: z.array(
    z.object({
      milestone: goalMilestoneSchema,
      dueOn: z.iso.date(),
      status: z.enum(['PENDING', 'ACHIEVED', 'MISSED', 'REVISED']),
    }),
  ),
  tasks: z.array(
    z.object({
      title: z.string(),
      target: z.number(),
      progress: z.number(),
      windowEnd: z.iso.date(),
      status: z.enum(['OPEN', 'DONE', 'MISSED', 'CANCELED']),
    }),
  ),
  training: z
    .object({
      version: z.number().int(),
      startsOn: z.iso.date(),
      structure: trainingPlanStructureSchema,
      upcoming: z.array(
        z.object({
          date: z.iso.date(),
          slot: daySlotSchema,
          status: scheduledSessionStatusSchema,
          planSessionKey: z.string(),
          title: z.string(),
          modality: sessionModalitySchema,
          minutes: z.number().int(),
        }),
      ),
      baseWeek: z.array(
        z.object({
          weekday: weekdaySchema,
          slot: daySlotSchema,
          planSessionKey: z.string(),
        }),
      ),
    })
    .nullable(),
  nutrition: z
    .object({
      version: z.number().int(),
      startsOn: z.iso.date(),
      structure: nutritionPlanStructureSchema,
    })
    .nullable(),
  physique: planPhysiqueSchema.nullable().default(null),
});
export type PlanRead = z.infer<typeof planReadSchema>;
