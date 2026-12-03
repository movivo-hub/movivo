import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const CONSENT_TYPE_LABELS: Record<string, string> = {
  DATA_PROCESSING: 'Tratamento de dados',
  HEALTH_DATA: 'Dados de saúde (art. 11)',
  MARKETING: 'Marketing',
  TERMS_OF_SERVICE: 'Termos de uso',
  AI_DISCLOSURE: 'Ciência do uso de IA',
  BODY_PHOTOS: 'Fotos do corpo',
  MENSTRUAL_CYCLE: 'Ciclo menstrual',
};

export const privacyControlSchema = z.object({
  key: z.string(),
  label: z.string(),
  ok: z.boolean(),
  detail: z.string(),
});
export type PrivacyControl = z.infer<typeof privacyControlSchema>;

export const privacyOverviewResponseSchema = z.object({
  data: z.object({
    consents: z.array(
      z.object({
        type: z.string(),
        active: z.number().int().nonnegative(),
        revoked: z.number().int().nonnegative(),
      }),
    ),
    healthReads: z.object({
      last7d: z.number().int().nonnegative(),
      last30d: z.number().int().nonnegative(),
      byActor: z.array(z.object({ name: z.string(), total: z.number().int() })),
    }),
    bulkViews7d: z.number().int().nonnegative(),
    subjects: z.object({
      total: z.number().int().nonnegative(),
      anonymized: z.number().int().nonnegative(),
    }),
    controls: z.array(privacyControlSchema),
    sensitiveEvents: z.array(
      z.object({
        id: z.number().int(),
        action: z.string(),
        actorName: z.string().nullable(),
        entityType: z.string(),
        createdAt: z.iso.datetime(),
      }),
    ),
  }),
  meta: controlCenterMetaSchema,
});
export type PrivacyOverviewResponse = z.infer<typeof privacyOverviewResponseSchema>;
