import { z } from 'zod';

import {
  controlCenterMetaSchema,
  controlCenterMetricSchema,
  controlCenterPillarSchema,
  controlCenterPillarSummarySchema,
} from './control-center.schema';

const dashboardHref = z.string().startsWith('/dashboard');

export const overviewToneSchema = z.enum(['NEUTRAL', 'OK', 'ATTENTION', 'CRITICAL']);
export type OverviewTone = z.infer<typeof overviewToneSchema>;

export const overviewKpiSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  metric: controlCenterMetricSchema,
  previous: z.number().finite().nullable(),
  comparedTo: z.string().min(1),
  better: z.enum(['UP', 'DOWN']),
  href: dashboardHref,
});
export type OverviewKpi = z.infer<typeof overviewKpiSchema>;

export const overviewTileSchema = z.object({
  label: z.string().min(1),
  metric: controlCenterMetricSchema,
  text: z.string().min(1).nullable().default(null),
  tone: overviewToneSchema.default('NEUTRAL'),
  href: dashboardHref,
});
export type OverviewTile = z.infer<typeof overviewTileSchema>;

export const overviewSegmentSchema = z.object({
  label: z.string().min(1),
  value: z.number().finite().nonnegative(),
  tone: overviewToneSchema.default('NEUTRAL'),
});
export type OverviewSegment = z.infer<typeof overviewSegmentSchema>;

export const overviewTabSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  href: dashboardHref,
  caption: z.string().min(1),
  segmentUnit: z.enum(['COUNT', 'BRL']).default('COUNT'),
  segments: z.array(overviewSegmentSchema),
  tiles: z.array(overviewTileSchema).length(4),
});
export type OverviewTab = z.infer<typeof overviewTabSchema>;

export const overviewCategorySchema = z.object({
  pillar: controlCenterPillarSchema,
  tabs: z.array(overviewTabSchema).min(1),
});
export type OverviewCategory = z.infer<typeof overviewCategorySchema>;

export const overviewRevenueMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  mrrCents: z.number().int(),
  receivedCents: z.number().int(),
  resultCents: z.number().int(),
  payingSubscribers: z.number().int().nonnegative(),
});
export type OverviewRevenueMonth = z.infer<typeof overviewRevenueMonthSchema>;

export const overviewDigestResponseSchema = z.object({
  data: z.object({
    pillars: z.array(controlCenterPillarSummarySchema),
    kpis: z.array(overviewKpiSchema),
    revenue: z.array(overviewRevenueMonthSchema),
    categories: z.array(overviewCategorySchema),
  }),
  meta: controlCenterMetaSchema,
});
export type OverviewDigestResponse = z.infer<typeof overviewDigestResponseSchema>;
export type OverviewDigest = OverviewDigestResponse['data'];
