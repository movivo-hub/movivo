import { z } from 'zod';

import { weekdaySchema } from '../anamnesis.schema';
import { goalMilestoneSchema, goalStrategySchema } from '../student/goal.schema';
import { nutritionPlanStructureSchema } from '../nutrition/nutrition.schema';
import {
  daySlotSchema,
  scheduledSessionStatusSchema,
  trainingPlanStructureSchema,
} from '../training/plan.schema';
import { sessionModalitySchema } from '../training/modality.schema';

export const planReadSchema = z.object({
  firstName: z.string().nullable(),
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
});
export type PlanRead = z.infer<typeof planReadSchema>;
