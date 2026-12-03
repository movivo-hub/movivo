import { z } from 'zod';

import { weekdaySchema } from '../anamnesis.schema';
import { nutritionPlanStructureSchema } from '../nutrition/nutrition.schema';
import { goalStrategySchema } from '../student/goal.schema';
import { coachedModalitySchema, sessionModalitySchema } from '../training/modality.schema';
import {
  daySlotSchema,
  planStatusSchema,
  sessionPrioritySchema,
  trainingPlanStructureSchema,
} from '../training/plan.schema';

export const protocolWeekPreviewSchema = z.object({
  weekStart: z.iso.date(),
  startsOn: z.iso.date(),
  sessions: z.array(
    z.object({
      date: z.iso.date(),
      slot: daySlotSchema,
      sessionKey: z.string(),
      occurrence: z.number().int(),
      title: z.string(),
      modality: sessionModalitySchema,
      priority: sessionPrioritySchema,
    }),
  ),
  dropped: z.array(z.object({ sessionKey: z.string(), title: z.string(), reason: z.string() })),
});
export type ProtocolWeekPreview = z.infer<typeof protocolWeekPreviewSchema>;

export const protocolWeekModelSchema = z.object({
  sessions: z.array(
    z.object({
      weekday: weekdaySchema,
      slot: daySlotSchema,
      sessionKey: z.string(),
      occurrence: z.number().int(),
    }),
  ),
  dropped: z.array(
    z.object({ sessionKey: z.string(), occurrence: z.number().int(), reason: z.string() }),
  ),
});
export type ProtocolWeekModel = z.infer<typeof protocolWeekModelSchema>;

export const protocolStrategySchema = goalStrategySchema.pick({
  title: true,
  modalityFocus: true,
  energyStrategy: true,
  studentMessage: true,
});

const protocolBase = {
  planId: z.uuid(),
  version: z.number().int(),
  status: planStatusSchema,
  editable: z.boolean(),
  strategy: protocolStrategySchema.nullable(),
  startsOn: z.iso.date(),
};

export const protocolReviewSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('TRAINING'),
    ...protocolBase,
    structure: trainingPlanStructureSchema,
    weekPreview: protocolWeekPreviewSchema,
    weekModel: protocolWeekModelSchema.optional(),
    exerciseOptions: z.array(
      z.object({
        id: z.string(),
        name: z.string(),
        measurement: z.enum(['REPS', 'DURATION']),
        muscleGroups: z.array(z.string()).optional(),
        equipment: z.array(z.string()).optional(),
      }),
    ),
  }),
  z.object({
    kind: z.literal('NUTRITION'),
    ...protocolBase,
    structure: nutritionPlanStructureSchema,
    foodOptions: z
      .array(
        z.object({
          id: z.string(),
          name: z.string(),
          category: z.string(),
          energyKcal: z.number(),
          proteinG: z.number(),
          carbsG: z.number(),
          fatG: z.number(),
        }),
      )
      .optional(),
  }),
]);
export type ProtocolReview = z.infer<typeof protocolReviewSchema>;

export const editProtocolRequestSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('TRAINING'), structure: trainingPlanStructureSchema }),
  z.object({ kind: z.literal('NUTRITION'), structure: nutritionPlanStructureSchema }),
]);
export type EditProtocolRequest = z.infer<typeof editProtocolRequestSchema>;

export const protocolAdjustmentRequestSchema = z.object({
  instruction: z.string().trim().min(1).max(1_000),
});
export type ProtocolAdjustmentRequest = z.infer<typeof protocolAdjustmentRequestSchema>;

export const protocolAdjustmentResponseSchema = z.object({
  id: z.uuid(),
  status: z.literal('RESOLVED'),
  outcome: z.literal('ADJUSTMENT_REQUESTED'),
});

export const protocolRegenerationResponseSchema = z.object({
  id: z.uuid(),
  status: z.literal('RESOLVED'),
  outcome: z.literal('REGENERATION_REQUESTED'),
});
export type ProtocolRegenerationResponse = z.infer<typeof protocolRegenerationResponseSchema>;

export const manualProtocolRequestSchema = z.discriminatedUnion('kind', [
  z
    .object({
      kind: z.literal('TRAINING'),
      modalities: z.array(coachedModalitySchema).min(1).max(3),
      failureCaseId: z.uuid().optional(),
    })
    .strict(),
  z.object({ kind: z.literal('NUTRITION'), failureCaseId: z.uuid() }).strict(),
]);
export type ManualProtocolRequest = z.infer<typeof manualProtocolRequestSchema>;

export const manualProtocolResponseSchema = z.object({ exceptionCaseId: z.uuid() });
export type ManualProtocolResponse = z.infer<typeof manualProtocolResponseSchema>;

export const modalityProtocolRequestSchema = z
  .object({
    modalities: z.array(coachedModalitySchema).min(1).max(3),
    instruction: z.string().trim().max(1_000).optional(),
  })
  .strict();
export type ModalityProtocolRequest = z.infer<typeof modalityProtocolRequestSchema>;

export const modalityProtocolResponseSchema = z.object({ status: z.literal('QUEUED') });
