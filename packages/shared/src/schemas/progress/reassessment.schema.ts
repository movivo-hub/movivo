import { z } from 'zod';

import { biologicalSexSchema, weekdaySchema } from '../anamnesis.schema';
import { measurementInputSchema } from '../body/body.schema';
import { daySlotSchema } from '../training/plan.schema';

const scale = z.number().int().min(1).max(5);
const note = (max: number) => z.string().trim().max(max);

export const cycleReassessmentAnswersSchema = z.object({
  measurements: z.array(measurementInputSchema).max(12),
  phase: z.object({
    overall: scale,
    trainingLoad: z.enum(['TOO_EASY', 'ADEQUATE', 'TOO_HARD']),
    foodPlanFit: scale,
    energy: scale,
    sleep: scale,
    stress: scale,
    recovery: scale,
  }),
  whatWorked: note(600),
  whatDidNot: note(600),
  routine: z.object({
    changed: z.boolean(),
    daysPerWeek: z.number().int().min(1).max(7).nullable(),
    sessionMinutes: z.number().int().min(10).max(240).nullable(),
    notes: note(400),
    weekdays: z.array(weekdaySchema).max(7).default([]),
    slot: daySlotSchema.nullable().default(null),
  }),
  goals: z.object({
    stillTheSame: z.boolean(),
    notes: note(400),
  }),
  health: z.object({
    newPainOrInjury: z.boolean(),
    newCondition: z.boolean(),
    notes: note(500),
  }),
  nutrition: z.object({
    difficulties: note(500),
    newRestrictions: note(300),
  }),
  freeText: note(800),
});
export type CycleReassessmentAnswers = z.infer<typeof cycleReassessmentAnswersSchema>;

export const cycleReassessmentViewSchema = z.object({
  id: z.uuid(),
  status: z.enum(['SENT', 'SUBMITTED', 'ANALYZED', 'PLANNED', 'FAILED']),
  cycleEndedOn: z.iso.date(),
  firstName: z.string().nullable(),
  biologicalSex: biologicalSexSchema.nullable(),
  photos: z.object({
    allowed: z.boolean(),
    consent: z.enum(['GRANTED', 'NOT_GRANTED', 'BLOCKED']),
    angles: z.array(z.enum(['FRONT', 'RIGHT', 'BACK', 'LEFT'])),
  }),
  latestMeasurements: z.array(
    z.object({ kind: z.string(), value: z.number(), measuredOn: z.iso.date() }),
  ),
});
export type CycleReassessmentView = z.infer<typeof cycleReassessmentViewSchema>;
