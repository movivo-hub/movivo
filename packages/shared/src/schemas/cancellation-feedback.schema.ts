import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';
import { marketingPeriodDaysSchema } from './marketing-analytics.schema';
import { subscriptionPlanIdSchema } from './subscription.schema';

export const CANCELLATION_REASONS = [
  'PRICE',
  'NO_TIME',
  'NO_RESULTS',
  'HARD_TO_FOLLOW',
  'INJURY',
  'PREFERS_IN_PERSON',
  'TAKING_A_BREAK',
  'OTHER',
] as const;

export const cancellationReasonSchema = z.enum(CANCELLATION_REASONS);
export type CancellationReason = z.infer<typeof cancellationReasonSchema>;

export const CANCELLATION_REASON_LABELS: Readonly<Record<CancellationReason, string>> = {
  PRICE: 'Está caro para mim agora',
  NO_TIME: 'Estou sem tempo para treinar',
  NO_RESULTS: 'Não vi o resultado que esperava',
  HARD_TO_FOLLOW: 'O plano ficou difícil de seguir',
  INJURY: 'Lesão ou problema de saúde',
  PREFERS_IN_PERSON: 'Prefiro acompanhamento presencial',
  TAKING_A_BREAK: 'Vou dar uma pausa e volto depois',
  OTHER: 'Outro motivo',
};

export const cancellationFeedbackSchema = z.strictObject({
  reason: cancellationReasonSchema,
  details: z.string().trim().max(500).default(''),
  contactOk: z.boolean().default(false),
});
export type CancellationFeedback = z.infer<typeof cancellationFeedbackSchema>;

export const cancelSubscriptionBodySchema = z.strictObject({
  reason: z.string().trim().max(500).optional(),
  feedback: cancellationFeedbackSchema.optional(),
});
export type CancelSubscriptionBody = z.input<typeof cancelSubscriptionBodySchema>;

export const cancellationReasonRowSchema = z.object({
  reason: cancellationReasonSchema,
  label: z.string(),
  count: z.number().int().nonnegative(),
});

export const cancellationContactSchema = z.object({
  userId: z.uuid(),
  name: z.string().nullable(),
  reason: cancellationReasonSchema,
  label: z.string(),
  details: z.string(),
  plan: subscriptionPlanIdSchema.nullable(),
  canceledAt: z.iso.datetime(),
});
export type CancellationContact = z.infer<typeof cancellationContactSchema>;

export const controlCenterCancellationsResponseSchema = z.object({
  data: z.object({
    periodDays: marketingPeriodDaysSchema,
    cancellations: z.number().int().nonnegative(),
    answered: z.number().int().nonnegative(),
    contactOk: z.number().int().nonnegative(),
    reasons: z.array(cancellationReasonRowSchema),
    contacts: z.array(cancellationContactSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterCancellationsResponse = z.infer<
  typeof controlCenterCancellationsResponseSchema
>;
