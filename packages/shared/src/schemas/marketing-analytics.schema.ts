import { z } from 'zod';

import { controlCenterMetaSchema, controlCenterMetricSchema } from './control-center.schema';

export const MARKETING_PERIOD_DAYS = [7, 30, 90] as const;
export type MarketingPeriodDays = (typeof MARKETING_PERIOD_DAYS)[number];
export const DEFAULT_MARKETING_PERIOD_DAYS: MarketingPeriodDays = 30;

export const marketingPeriodDaysSchema = z.union([z.literal(7), z.literal(30), z.literal(90)]);

export function parseMarketingPeriodDays(value: unknown): MarketingPeriodDays {
  const parsed = marketingPeriodDaysSchema.safeParse(Number(value));
  return parsed.success ? parsed.data : DEFAULT_MARKETING_PERIOD_DAYS;
}

export const periodComparisonSchema = z.object({
  current: z.number().finite().nullable(),
  previous: z.number().finite().nullable(),
});
export type PeriodComparison = z.infer<typeof periodComparisonSchema>;

export const webAnalyticsStatusSchema = z.enum(['OK', 'NOT_CONFIGURED', 'ERROR']);
export type WebAnalyticsStatus = z.infer<typeof webAnalyticsStatusSchema>;

const nonNegativeInt = z.number().int().nonnegative();

export const webAnalyticsDailyPointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  visitors: nonNegativeInt,
  pageviews: nonNegativeInt,
});
export type WebAnalyticsDailyPoint = z.infer<typeof webAnalyticsDailyPointSchema>;

export const webAnalyticsRowSchema = z.object({
  value: z.string(),
  visitors: nonNegativeInt,
  views: nonNegativeInt,
});
export type WebAnalyticsRow = z.infer<typeof webAnalyticsRowSchema>;

export const webAnalyticsBreakdownsSchema = z.object({
  pages: z.array(webAnalyticsRowSchema),
  entryPages: z.array(webAnalyticsRowSchema),
  referrers: z.array(webAnalyticsRowSchema),
  utmSources: z.array(webAnalyticsRowSchema),
  utmMediums: z.array(webAnalyticsRowSchema),
  utmCampaigns: z.array(webAnalyticsRowSchema),
  countries: z.array(webAnalyticsRowSchema),
  regions: z.array(webAnalyticsRowSchema),
  devices: z.array(webAnalyticsRowSchema),
  browsers: z.array(webAnalyticsRowSchema),
  operatingSystems: z.array(webAnalyticsRowSchema),
});
export type WebAnalyticsBreakdowns = z.infer<typeof webAnalyticsBreakdownsSchema>;

export const landingEventRowSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  visitors: nonNegativeInt,
  total: nonNegativeInt,
});
export type LandingEventRow = z.infer<typeof landingEventRowSchema>;

export const webAnalyticsLandingSchema = z.object({
  landingVisitors: nonNegativeInt,
  sections: z.array(landingEventRowSchema),
  ctaClicks: z.array(landingEventRowSchema),
  planSelections: z.array(landingEventRowSchema),
  faqOpens: z.array(landingEventRowSchema),
  formStarted: periodComparisonSchema,
  ctaVisitors: periodComparisonSchema,
  instagramClicks: nonNegativeInt,
});
export type WebAnalyticsLanding = z.infer<typeof webAnalyticsLandingSchema>;

export const webExperimentSchema = z.object({
  id: z.number().int(),
  name: z.string().min(1),
  featureFlagKey: z.string().nullable(),
  status: z.enum(['DRAFT', 'RUNNING', 'COMPLETE']),
  startDate: z.string().nullable(),
  endDate: z.string().nullable(),
});
export type WebExperiment = z.infer<typeof webExperimentSchema>;

export const webAnalyticsKpisSchema = z.object({
  visitors: periodComparisonSchema,
  pageviews: periodComparisonSchema,
  sessions: periodComparisonSchema,
  bounceRate: periodComparisonSchema,
  avgSessionSeconds: periodComparisonSchema,
  pagesPerSession: periodComparisonSchema,
});
export type WebAnalyticsKpis = z.infer<typeof webAnalyticsKpisSchema>;

export const controlCenterWebAnalyticsResponseSchema = z.object({
  data: z.object({
    status: webAnalyticsStatusSchema,
    reason: z.string().nullable(),
    periodDays: marketingPeriodDaysSchema,
    fetchedAt: z.iso.datetime().nullable(),
    kpis: webAnalyticsKpisSchema.nullable(),
    daily: z.array(webAnalyticsDailyPointSchema),
    breakdowns: webAnalyticsBreakdownsSchema.nullable(),
    landing: webAnalyticsLandingSchema.nullable(),
    experiments: z.array(webExperimentSchema).nullable(),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterWebAnalyticsResponse = z.infer<
  typeof controlCenterWebAnalyticsResponseSchema
>;

const suppressibleCount = z
  .number()
  .int()
  .nonnegative()
  .nullable()
  .refine((value) => value === null || value === 0 || value >= 10, 'Célula entre 1 e 9.');

export const acquisitionPacePointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  started: z.number().int().nonnegative(),
  submitted: z.number().int().nonnegative(),
});
export type AcquisitionPacePoint = z.infer<typeof acquisitionPacePointSchema>;

export const periodMetricSchema = z.object({
  current: controlCenterMetricSchema,
  previous: controlCenterMetricSchema,
});
export type PeriodMetric = z.infer<typeof periodMetricSchema>;

export const referrerRowSchema = z.object({
  host: z.string().min(1),
  count: z.number().int().min(10),
});

export const planMixRowSchema = z.object({
  plan: z.string().min(1),
  label: z.string().min(1),
  selected: suppressibleCount,
  contracted: suppressibleCount,
});
export type PlanMixRow = z.infer<typeof planMixRowSchema>;

export const controlCenterMarketingInsightsResponseSchema = z.object({
  data: z.object({
    periodDays: marketingPeriodDaysSchema,
    funnel: z.object({
      started: periodMetricSchema,
      submitted: periodMetricSchema,
      trialStarted: periodMetricSchema,
      paid: periodMetricSchema,
    }),
    pace: z.array(acquisitionPacePointSchema),
    medianMinutesToSubmit: controlCenterMetricSchema,
    medianDaysToPaid: controlCenterMetricSchema,
    referrers: z.array(referrerRowSchema),
    suppressedReferrers: nonNegativeInt,
    planMix: z.array(planMixRowSchema),
    minimumSegmentSize: z.literal(10),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterMarketingInsightsResponse = z.infer<
  typeof controlCenterMarketingInsightsResponseSchema
>;

export const LANDING_CTA_EVENTS = {
  hero_start_trial: { label: 'Abertura (topo)', startsTrial: true },
  nav_start_trial: { label: 'Menu superior', startsTrial: true },
  whatsapp_start_trial: { label: 'Seção WhatsApp', startsTrial: true },
  follow_up_start_trial: { label: 'Seção Acompanhamento', startsTrial: true },
  pricing_start_trial: { label: 'Seção de preços', startsTrial: true },
  sticky_mobile_start_trial: { label: 'Botão fixo no celular', startsTrial: true },
  final_start_trial: { label: 'Chamada final', startsTrial: true },
  footer_start_trial: { label: 'Rodapé', startsTrial: true },
  hero_learn_more: { label: 'Abertura (saiba mais)', startsTrial: false },
} as const satisfies Record<string, { label: string; startsTrial: boolean }>;
export type LandingCtaEventName = keyof typeof LANDING_CTA_EVENTS;

export const LANDING_SECTION_LABELS = {
  hero: 'Abertura',
  problem: 'Problema',
  solution: 'Solução',
  how_it_works: 'Como funciona',
  whatsapp: 'WhatsApp',
  modalities: 'Modalidades',
  nutrition: 'Nutrição',
  follow_up: 'Acompanhamento',
  audience: 'Para quem é',
  pricing: 'Preços',
  trust: 'Confiança',
  faq: 'Perguntas frequentes',
} as const satisfies Record<string, string>;
export type LandingSectionId = keyof typeof LANDING_SECTION_LABELS;
