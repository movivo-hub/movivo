import { z } from 'zod';

import { ControlCenterCapability, ControlCenterRole } from '../enums/control-center';
import { studentPhotoAssessmentsSchema } from './body/photo-assessment-audit.schema';
import { expenseCategorySchema } from './expense.schema';
import { followUpAnalysisSchema } from './progress/review.schema';

const roleValues = Object.values(ControlCenterRole) as [ControlCenterRole, ...ControlCenterRole[]];
const capabilityValues = Object.values(ControlCenterCapability) as [
  ControlCenterCapability,
  ...ControlCenterCapability[],
];

export const controlCenterRoleSchema = z.enum(roleValues);
export const controlCenterCapabilitySchema = z.enum(capabilityValues);

export const dataAvailabilitySchema = z.enum(['AVAILABLE', 'PROXY', 'UNAVAILABLE']);
export type DataAvailability = z.infer<typeof dataAvailabilitySchema>;

export const controlCenterMetricSchema = z.object({
  value: z.number().finite().nullable(),
  unit: z.enum(['COUNT', 'PERCENT', 'BRL', 'MILLISECONDS', 'MINUTES', 'RATIO', 'MONTHS']),
  status: dataAvailabilitySchema,
  definition: z.string().min(1),
});
export type ControlCenterMetric = z.infer<typeof controlCenterMetricSchema>;

export const controlCenterMetaSchema = z.object({
  generatedAt: z.iso.datetime(),
  timezone: z.literal('America/Sao_Paulo'),
  dataQuality: z.array(z.string()),
});

export const controlCenterSessionSchema = z.object({
  userId: z.uuid(),
  role: controlCenterRoleSchema,
  capabilities: z.array(controlCenterCapabilitySchema),
});
export type ControlCenterSession = z.infer<typeof controlCenterSessionSchema>;

export const controlCenterTimeSeriesPointSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  value: z.number().int().nonnegative(),
});
export type ControlCenterTimeSeriesPoint = z.infer<typeof controlCenterTimeSeriesPointSchema>;

const kAnonymousCount = z
  .number()
  .int()
  .nonnegative()
  .refine((value) => value === 0 || value >= 10, 'Célula entre 1 e 9 viola o k-anonimato.');

export const controlCenterHeatmapCellSchema = z.object({
  dayOfWeek: z.number().int().min(0).max(6),
  hour: z.number().int().min(0).max(23),
  value: kAnonymousCount,
});
export type ControlCenterHeatmapCell = z.infer<typeof controlCenterHeatmapCellSchema>;

export const controlCenterPillarSchema = z.enum([
  'STUDENTS',
  'FINANCE',
  'MARKETING',
  'AI',
  'SYSTEM',
]);
export type ControlCenterPillar = z.infer<typeof controlCenterPillarSchema>;

export const controlCenterPillarStateSchema = z.enum(['OK', 'ATTENTION', 'CRITICAL']);
export type ControlCenterPillarState = z.infer<typeof controlCenterPillarStateSchema>;

export const controlCenterLabeledMetricSchema = z.object({
  label: z.string().min(1),
  metric: controlCenterMetricSchema,
});

export const controlCenterPillarSignalSchema = z.object({
  label: z.string().min(1),
  state: controlCenterPillarStateSchema,
  text: z.string().min(1),
});
export type ControlCenterPillarSignal = z.infer<typeof controlCenterPillarSignalSchema>;

export const controlCenterPillarSummarySchema = z.object({
  pillar: controlCenterPillarSchema,
  label: z.string().min(1),
  state: controlCenterPillarStateSchema,
  href: z.string().startsWith('/dashboard'),
  headline: controlCenterLabeledMetricSchema,
  details: z.array(controlCenterLabeledMetricSchema),
  signals: z.array(controlCenterPillarSignalSchema).default([]),
  reason: z.string().nullable(),
});
export type ControlCenterPillarSummary = z.infer<typeof controlCenterPillarSummarySchema>;

export const controlCenterOverviewResponseSchema = z.object({
  data: z.object({ pillars: z.array(controlCenterPillarSummarySchema) }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterOverviewResponse = z.infer<typeof controlCenterOverviewResponseSchema>;

export const marketingSegmentDimensionSchema = z.enum([
  'PRIMARY_GOAL',
  'MODALITY',
  'TRAINING_LOCATION',
  'PREFERRED_PERIOD',
  'AGE_BAND',
  'BIOLOGICAL_SEX',
]);
export type MarketingSegmentDimension = z.infer<typeof marketingSegmentDimensionSchema>;

export const marketingSegmentSchema = z.object({
  dimension: marketingSegmentDimensionSchema,
  value: z.string(),
  label: z.string().min(1),
  count: z.number().int().nonnegative().min(10),
});

export const anamnesisFunnelStepSchema = z.object({
  step: z.number().int().min(1).max(9),
  toStep: z.number().int().min(1).max(9).optional(),
  label: z.string().min(1),
  reached: kAnonymousCount,
  completed: kAnonymousCount,
  abandoned: kAnonymousCount,
  abandonRate: z.number().min(0).max(1).nullable(),
});
export type AnamnesisFunnelStep = z.infer<typeof anamnesisFunnelStepSchema>;

export const anamnesisFunnelSchema = z.object({
  settledSessions: kAnonymousCount,
  steps: z.array(anamnesisFunnelStepSchema),
  worstStep: z.number().int().min(1).max(9).nullable(),
  exitPoint: z.object({
    status: dataAvailabilitySchema,
    step: z.number().int().min(1).max(9).nullable(),
    checkpoint: z.string().nullable(),
    count: kAnonymousCount.nullable(),
    reason: z.string().min(1),
  }),
});

export const acquisitionChannelSchema = z.object({
  channel: z.string().min(1),
  mapped: z.boolean(),
  raw: z.string().min(1),
  count: kAnonymousCount,
});
export type AcquisitionChannel = z.infer<typeof acquisitionChannelSchema>;

export const ATTRIBUTION_WINDOW_DAYS = 60;

export const MATURE_COHORT_MONTHS = 3;

export const LTV_TO_CAC_TARGET = 3;
export const PAYBACK_TARGET_MONTHS = 3;

export const channelSignalSchema = z.enum(['GREEN', 'ATTENTION', 'CRITICAL', 'UNKNOWN']);
export type ChannelSignal = z.infer<typeof channelSignalSchema>;

export const channelEconomicsSchema = z.object({
  channel: z.string().min(1),
  mapped: z.boolean(),
  students: kAnonymousCount,
  converted: z.number().int().nonnegative(),
  investmentBrl: z.number().nonnegative().nullable(),
  investmentStatus: z.enum(['INVESTED', 'NO_DIRECT_INVESTMENT']),
  cac: controlCenterMetricSchema,
  receivedRevenue: controlCenterMetricSchema,
  roas: controlCenterMetricSchema,
  ltv: controlCenterMetricSchema,
  ltvToCac: controlCenterMetricSchema,
  paybackMonths: controlCenterMetricSchema,
  signal: channelSignalSchema,
});
export type ChannelEconomics = z.infer<typeof channelEconomicsSchema>;

export const campaignEconomicsSchema = channelEconomicsSchema
  .omit({ channel: true, mapped: true })
  .extend({
    campaign: z.string().min(1),
    channel: z.string().min(1),
  });
export type CampaignEconomics = z.infer<typeof campaignEconomicsSchema>;

export const creativeRowSchema = z.object({
  content: z.string().min(1),
  campaign: z.string().nullable(),
  students: kAnonymousCount,
  converted: z.number().int().nonnegative(),
});
export type CreativeRow = z.infer<typeof creativeRowSchema>;

export const monthlySpendRowSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  channel: z.string().min(1),
  amountBrl: z.number(),
});
export type MonthlySpendRow = z.infer<typeof monthlySpendRowSchema>;

export const controlCenterCampaignsResponseSchema = z.object({
  data: z.object({
    campaigns: z.array(campaignEconomicsSchema),
    suppressedCampaigns: z.number().int().nonnegative(),
    creatives: z.array(creativeRowSchema).default([]),
    suppressedCreatives: z.number().int().nonnegative().default(0),
    monthlySpend: z.array(monthlySpendRowSchema).default([]),
    minimumSegmentSize: z.literal(10),
    attributionWindowDays: z.number().int().positive(),
    matureCohorts: z.number().int().nonnegative(),
    mediaInvestmentBrl: z.number(),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterCampaignsResponse = z.infer<typeof controlCenterCampaignsResponseSchema>;

export const adSpendEntrySchema = z.object({
  id: z.uuid(),
  channel: z.string().min(1),
  campaign: z.string().min(1),
  spentOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  amountCents: z.number().int(),
  reversesAdSpendId: z.uuid().nullable(),
  createdAt: z.iso.datetime(),
});
export type AdSpendEntry = z.infer<typeof adSpendEntrySchema>;

export const controlCenterTrialConversionSchema = z.object({
  status: dataAvailabilitySchema,
  trialsStarted: kAnonymousCount.nullable(),
  converted: kAnonymousCount.nullable(),
  conversionRatePercent: z.number().min(0).max(100).nullable(),
  medianDaysToConversion: z.number().nonnegative().nullable(),
  reconstructedEntries: z.number().int().nonnegative(),
  reason: z.string().nullable(),
});
export type ControlCenterTrialConversion = z.infer<typeof controlCenterTrialConversionSchema>;

export const controlCenterMarketingResponseSchema = z.object({
  data: z.object({
    funnel: z.object({
      formStarted: controlCenterMetricSchema,
      formSubmitted: controlCenterMetricSchema,
      planActive: controlCenterMetricSchema,
      subscriptionActive: controlCenterMetricSchema,
    }),
    anamnesisFunnel: anamnesisFunnelSchema,
    acquisition: controlCenterMetricSchema,
    acquisitionChannels: z.array(acquisitionChannelSchema),
    suppressedChannels: z.number().int().nonnegative(),
    channelEconomics: z.array(channelEconomicsSchema),
    attributionWindowDays: z.number().int().positive(),
    matureCohorts: z.number().int().nonnegative(),
    mediaInvestmentBrl: z.number(),
    attributionNotCaptured: z.number().int().nonnegative(),
    trialConversion: controlCenterTrialConversionSchema,
    segments: z.array(marketingSegmentSchema),
    signupSeasonality: z.array(controlCenterHeatmapCellSchema),
    suppressedSegments: z.number().int().nonnegative(),
    minimumSegmentSize: z.literal(10),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterMarketingResponse = z.infer<typeof controlCenterMarketingResponseSchema>;

const nullableText = z.string().nullable();

export const churnRiskSignalSchema = z.object({
  code: z.enum(['SEM_MENSAGEM', 'CHECKIN_SEM_RESPOSTA', 'RENOVACAO_PROXIMA']),
  label: z.string().min(1),
});
export type ChurnRiskSignal = z.infer<typeof churnRiskSignalSchema>;

export const churnRiskSchema = z.object({
  score: z.number().int().min(0).max(3),
  signals: z.array(churnRiskSignalSchema),
});
export type ChurnRisk = z.infer<typeof churnRiskSchema>;

export const controlCenterStudentSummarySchema = z.object({
  id: z.uuid(),
  name: nullableText,
  email: nullableText,
  phoneNumber: z.string(),
  status: z.string(),
  subscriptionStatus: nullableText,
  subscriptionPlan: nullableText,
  planStatus: nullableText,
  enrolledAt: z.iso.datetime().nullable(),
  churnRisk: churnRiskSchema,
});
export type ControlCenterStudentSummary = z.infer<typeof controlCenterStudentSummarySchema>;

export const controlCenterNorthStarSchema = z.object({
  averageCompletions: controlCenterMetricSchema,
  target: z.number().int().positive(),
  reportingRate: controlCenterMetricSchema,
  cohortSize: z.number().int().nonnegative(),
  bySource: z.array(
    z.object({
      source: z.enum([
        'LINK',
        'WHATSAPP_TEXT',
        'WHATSAPP_SCREENSHOT',
        'FIT_FILE',
        'GPX_FILE',
        'STAFF',
      ]),
      completions: z.number().int().nonnegative(),
    }),
  ),
});
export type ControlCenterNorthStar = z.infer<typeof controlCenterNorthStarSchema>;

export const controlCenterStudentsResponseSchema = z.object({
  data: z.object({
    students: z.array(controlCenterStudentSummarySchema),
    aiBlockedRate: controlCenterMetricSchema,
    northStar: controlCenterNorthStarSchema,
    declaredAdherenceRate: controlCenterMetricSchema,
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterStudentsResponse = z.infer<typeof controlCenterStudentsResponseSchema>;

export const controlCenterConversationSummarySchema = z.object({
  studentId: z.uuid(),
  name: nullableText,
  phoneNumber: z.string(),
  lastMessageAt: z.iso.datetime(),
  aiPaused: z.boolean(),
  unreadCount: z.number().int().min(0),
});
export type ControlCenterConversationSummary = z.infer<
  typeof controlCenterConversationSummarySchema
>;

export const controlCenterConversationsResponseSchema = z.object({
  data: z.object({ conversations: z.array(controlCenterConversationSummarySchema) }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterConversationsResponse = z.infer<
  typeof controlCenterConversationsResponseSchema
>;

export const controlCenterConversationMediaSchema = z.object({
  kind: z.enum(['AUDIO', 'IMAGE']),
  status: z.enum(['PENDING', 'READY', 'FAILED']),
  mimeType: z.string().nullable(),
  seconds: z.number().int().min(0).nullable(),
});
export type ControlCenterConversationMedia = z.infer<typeof controlCenterConversationMediaSchema>;

export const controlCenterConversationMessageSchema = z.object({
  id: z.uuid(),
  direction: z.enum(['INBOUND', 'OUTBOUND']),
  messageType: z.enum(['TEXT', 'IMAGE', 'AUDIO', 'TEMPLATE', 'SYSTEM']),
  content: z.string(),
  createdAt: z.iso.datetime(),
  origin: z.enum(['STUDENT', 'AGENT', 'SYSTEM', 'PROFESSIONAL']).nullable(),
  media: controlCenterConversationMediaSchema.nullable(),
});
export type ControlCenterConversationMessage = z.infer<
  typeof controlCenterConversationMessageSchema
>;

export const controlCenterConversationMessagesResponseSchema = z.object({
  data: z.object({
    student: z.object({
      id: z.uuid(),
      name: nullableText,
      phoneNumber: z.string(),
    }),
    messages: z.array(controlCenterConversationMessageSchema),
    olderCursor: z.iso.datetime().nullable(),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterConversationMessagesResponse = z.infer<
  typeof controlCenterConversationMessagesResponseSchema
>;

export const controlCenterConversationReadInputSchema = z.object({
  upTo: z.iso.datetime().optional(),
});
export type ControlCenterConversationReadInput = z.infer<
  typeof controlCenterConversationReadInputSchema
>;

export const controlCenterConversationReadResponseSchema = z.object({
  data: z.object({ studentId: z.uuid(), unreadCount: z.number().int().min(0) }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterConversationReadResponse = z.infer<
  typeof controlCenterConversationReadResponseSchema
>;

export const controlCenterConversationAiAttendanceInputSchema = z.object({
  paused: z.boolean(),
});
export type ControlCenterConversationAiAttendanceInput = z.infer<
  typeof controlCenterConversationAiAttendanceInputSchema
>;

export const controlCenterConversationAiAttendanceResponseSchema = z.object({
  data: z.object({ studentId: z.uuid(), aiPaused: z.boolean() }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterConversationAiAttendanceResponse = z.infer<
  typeof controlCenterConversationAiAttendanceResponseSchema
>;

export const CONTROL_CENTER_MANUAL_MESSAGE_MAX_LENGTH = 2000;

export const controlCenterConversationSendInputSchema = z.object({
  text: z
    .string()
    .trim()
    .min(1, 'Escreva uma mensagem.')
    .max(
      CONTROL_CENTER_MANUAL_MESSAGE_MAX_LENGTH,
      `A mensagem pode ter no máximo ${CONTROL_CENTER_MANUAL_MESSAGE_MAX_LENGTH} caracteres.`,
    ),
});
export type ControlCenterConversationSendInput = z.infer<
  typeof controlCenterConversationSendInputSchema
>;

export const controlCenterConversationSendResponseSchema = z.object({
  data: z.object({ message: controlCenterConversationMessageSchema }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterConversationSendResponse = z.infer<
  typeof controlCenterConversationSendResponseSchema
>;

export const controlCenterConversationMessageEventSchema = z.object({
  studentId: z.uuid(),
  direction: z.enum(['INBOUND', 'OUTBOUND']),
  at: z.iso.datetime(),
  messageId: z.uuid().optional(),
});
export type ControlCenterConversationMessageEvent = z.infer<
  typeof controlCenterConversationMessageEventSchema
>;

export const controlCenterConversationReadEventSchema = z.object({
  studentId: z.uuid(),
  unreadCount: z.number().int().min(0),
});
export type ControlCenterConversationReadEvent = z.infer<
  typeof controlCenterConversationReadEventSchema
>;

export const controlCenterConversationAttendanceEventSchema = z.object({
  studentId: z.uuid(),
  aiPaused: z.boolean(),
});
export type ControlCenterConversationAttendanceEvent = z.infer<
  typeof controlCenterConversationAttendanceEventSchema
>;

export const controlCenterConversationPhotoResponseSchema = z.object({
  data: z.object({ url: z.url().nullable() }),
});
export type ControlCenterConversationPhotoResponse = z.infer<
  typeof controlCenterConversationPhotoResponseSchema
>;

export const controlCenterTimelineEventCodeSchema = z.enum([
  'ANAMNESIS_STARTED',
  'ANAMNESIS_SUBMITTED',
  'PLAN_PUBLISHED',
  'SESSION_COMPLETED',
  'CHECKIN_ANSWERED',
  'SUBSCRIPTION_CREATED',
  'TRIAL_ENDED',
  'PAID_PERIOD_STARTED',
  'SUBSCRIPTION_CANCELED',
  'EXCEPTION_OPENED',
  'EXCEPTION_RESOLVED',
  'CONVERSATION_DAY',
]);
export type ControlCenterTimelineEventCode = z.infer<typeof controlCenterTimelineEventCodeSchema>;

export const controlCenterTimelineParamsSchema = z.record(
  z.string(),
  z.union([z.string(), z.number(), z.null()]),
);
export type ControlCenterTimelineParams = z.infer<typeof controlCenterTimelineParamsSchema>;

export const controlCenterTimelineEventSchema = z.object({
  at: z.iso.datetime(),
  kind: z.enum([
    'ANAMNESIS',
    'PLAN',
    'TRAINING',
    'CHECKIN',
    'CONVERSATION',
    'SUBSCRIPTION',
    'EXCEPTION',
  ]),
  code: controlCenterTimelineEventCodeSchema,
  params: controlCenterTimelineParamsSchema,
});
export type ControlCenterTimelineEvent = z.infer<typeof controlCenterTimelineEventSchema>;

export const controlCenterStudentDetailResponseSchema = z.object({
  data: z.object({
    student: controlCenterStudentSummarySchema.extend({
      anamnesisStatus: nullableText,
      acquisition: z
        .object({
          channel: z.string().min(1),
          mapped: z.boolean(),
          raw: z.string().min(1),
          campaign: nullableText,
          content: nullableText,
          referrerHost: nullableText,
          capturedAt: z.iso.datetime(),
        })
        .nullable(),
      plan: z.object({
        training: z
          .object({
            version: z.number().int().positive(),
            publishedAt: z.iso.datetime().nullable(),
          })
          .nullable(),
        nutrition: z
          .object({
            version: z.number().int().positive(),
            publishedAt: z.iso.datetime().nullable(),
          })
          .nullable(),
        strategy: nullableText,
        goal: nullableText,
        modalities: z.array(z.enum(['STRENGTH', 'RUNNING', 'HYROX'])).default([]),
      }),
      adherence: z.object({
        windowDays: z.number().int().positive(),
        planned: z.number().int().nonnegative(),
        done: z.number().int().nonnegative(),
        rate: controlCenterMetricSchema,
      }),
      checkins: z.object({
        sent: z.number().int().nonnegative(),
        answered: z.number().int().nonnegative(),
        responseRate: controlCenterMetricSchema,
      }),
      executions: z.array(
        z.object({
          id: z.uuid(),
          performedOn: z.string(),
          modality: z.string(),
          status: z.string(),
          rpe: z.number().nullable(),
          durationMinutes: z.number().int().nullable(),
        }),
      ),
      exceptions: z.array(
        z.object({
          id: z.uuid(),
          kind: z.string(),
          priority: z.string(),
          domain: z.string(),
          summary: z.string(),
          createdAt: z.iso.datetime(),
        }),
      ),
      decisions: z.array(
        z.object({
          action: z.string(),
          verdict: nullableText,
          decidedBy: nullableText,
          createdAt: z.iso.datetime(),
        }),
      ),
      timeline: z.array(controlCenterTimelineEventSchema),
      aiQuality: z.object({
        blockedRate: controlCenterMetricSchema,
        blocked: z.number().int().nonnegative(),
        validated: z.number().int().nonnegative(),
      }),
      health: z
        .object({
          parqState: nullableText,
          painReports: z.array(z.object({ at: z.iso.datetime(), text: z.string() })),
          photoAssessment: studentPhotoAssessmentsSchema.optional(),
        })
        .nullable(),
      followUp: z
        .object({
          weekStart: z.string(),
          status: z.enum(['ON_TRACK', 'ATTENTION', 'OFF_TRACK']),
          summary: z.string(),
          recovery: followUpAnalysisSchema.nullable(),
          habits: followUpAnalysisSchema.nullable(),
        })
        .nullable(),
    }),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterStudentDetailResponse = z.infer<
  typeof controlCenterStudentDetailResponseSchema
>;

export const controlCenterPercentilesSchema = z.object({
  samples: z.number().int().nonnegative(),
  p50: controlCenterMetricSchema,
  p95: controlCenterMetricSchema,
  p99: controlCenterMetricSchema,
});
export type ControlCenterPercentiles = z.infer<typeof controlCenterPercentilesSchema>;

export const controlCenterAiLatencySliceSchema = z.object({
  model: z.string(),
  jobType: z.string(),
  samples: z.number().int().nonnegative(),
  p50: z.number().finite().nullable(),
  p95: z.number().finite().nullable(),
  p99: z.number().finite().nullable(),
});
export type ControlCenterAiLatencySlice = z.infer<typeof controlCenterAiLatencySliceSchema>;

export const controlCenterSloStatusSchema = z.enum(['GREEN', 'YELLOW', 'RED', 'UNKNOWN']);
export type ControlCenterSloStatus = z.infer<typeof controlCenterSloStatusSchema>;

export const controlCenterSloSchema = z.object({
  key: z.string().min(1),
  title: z.string().min(1),
  objective: z.string().min(1),
  explanation: z.string().min(1),
  targetPercent: z.number().finite(),
  currentPercent: z.number().finite().nullable(),
  samples: z.number().int().nonnegative(),
  errorBudgetConsumedPercent: z.number().finite().nullable(),
  status: controlCenterSloStatusSchema,
});
export type ControlCenterSlo = z.infer<typeof controlCenterSloSchema>;

export const controlCenterPendingCapabilitySchema = z.object({
  title: z.string().min(1),
  reason: z.string().min(1),
  dependency: z.string().min(1),
  plannedFor: z.string().min(1),
});
export type ControlCenterPendingCapability = z.infer<typeof controlCenterPendingCapabilitySchema>;

export const controlCenterSystemResponseSchema = z.object({
  data: z.object({
    databaseLatency: controlCenterMetricSchema,
    redisLatency: controlCenterMetricSchema,
    aiJobs: controlCenterMetricSchema,
    aiFailures: controlCenterMetricSchema,
    aiLatency: controlCenterPercentilesSchema,
    aiLatencyByModel: z.array(controlCenterAiLatencySliceSchema),
    aiLatencyP95Daily: z.array(controlCenterTimeSeriesPointSchema),
    whatsappLatency: controlCenterPercentilesSchema,
    whatsappLatencyP95Daily: z.array(controlCenterTimeSeriesPointSchema),
    slos: z.array(controlCenterSloSchema).min(3).max(5),
    pendingCapabilities: z.array(controlCenterPendingCapabilitySchema),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterSystemResponse = z.infer<typeof controlCenterSystemResponseSchema>;

export const evolutionConnectionStateSchema = z.enum([
  'NOT_CONFIGURED',
  'CONNECTING',
  'CONNECTED',
  'DISCONNECTED',
]);
export type EvolutionConnectionState = z.infer<typeof evolutionConnectionStateSchema>;

export const controlCenterIntegrationResponseSchema = z.object({
  data: z.object({
    whatsapp: z.object({
      configured: z.boolean(),
      instanceName: z.string().nullable(),
      status: evolutionConnectionStateSchema,
      qrCodeBase64: z.string().nullable(),
      server: z
        .object({
          version: z.string().nullable(),
          whatsappWebVersion: z.string().nullable(),
          latestVersion: z.string().nullable(),
          latestPublishedAt: z.string().nullable(),
          updateAvailable: z.boolean(),
        })
        .nullable()
        .optional(),
    }),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterIntegrationResponse = z.infer<
  typeof controlCenterIntegrationResponseSchema
>;

export const createWhatsappInstanceSchema = z.object({
  instanceName: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-z0-9-]+$/, 'Use apenas letras minúsculas, números e hífens.'),
});
export type CreateWhatsappInstanceInput = z.infer<typeof createWhatsappInstanceSchema>;

const monthKey = z.string().regex(/^\d{4}-\d{2}$/);

export const controlCenterRenewalSliceSchema = z.object({
  month: monthKey,
  plan: z.string(),
  subscriptions: z.number().int().nonnegative(),
  amountBrl: z.number().nonnegative(),
});

export const controlCenterRenewalRiskSchema = z.object({
  subscriptionId: z.uuid(),
  plan: z.string(),
  currentPeriodEnd: z.iso.datetime(),
  amountBrl: z.number().nonnegative(),
  riskSignal: z.string().min(1),
});

export const controlCenterChurnReasonSchema = z.object({
  reason: z.string(),
  total: z.number().int().nonnegative(),
  last90Days: z.number().int().nonnegative(),
});

export const controlCenterPlanRevenueSchema = z.object({
  plan: z.string(),
  activeSubscriptions: z.number().int().nonnegative(),
  mrrBrl: z.number().nonnegative(),
  arrBrl: z.number().nonnegative(),
});

export const controlCenterAiModelCostSchema = z.object({
  model: z.string(),
  jobs: z.number().int().nonnegative(),
  tokensInput: z.number().int().nonnegative(),
  tokensOutput: z.number().int().nonnegative(),
  costBrl: z.number().nonnegative().nullable(),
});

export const controlCenterEntryCohortSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  cohortSize: kAnonymousCount,
  converted: z.number().int().nonnegative(),
  conversionRatePercent: z.number().min(0).max(100),
  retained: z.number().int().nonnegative(),
  retentionPercent: z.number().min(0).max(100),
  reconstructed: z.boolean(),
});
export type ControlCenterEntryCohort = z.infer<typeof controlCenterEntryCohortSchema>;

export const controlCenterCostByCategorySchema = z.object({
  category: expenseCategorySchema,
  amountBrl: z.number(),
});

export const controlCenterCostByMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  amountBrl: z.number(),
});

export const controlCenterReceivedByMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  grossBrl: z.number(),
  netBrl: z.number(),
  settlements: z.number().int().nonnegative(),
});
export type ControlCenterReceivedByMonth = z.infer<typeof controlCenterReceivedByMonthSchema>;

export const financialProjectionMonthSchema = z.object({
  month: z.string().regex(/^\d{4}-\d{2}$/),
  projectedRevenueBrl: z.number(),
  projectedCostBrl: z.number(),
  projectedResultBrl: z.number(),
});

export const financialProjectionScenarioSchema = z.object({
  scenario: z.enum(['CONSERVATIVE', 'BASE', 'OPTIMISTIC']),
  revenueFactor: z.number().positive(),
  costFactor: z.number().positive(),
  months: z.array(financialProjectionMonthSchema).length(3),
  totalRevenueBrl: z.number(),
  totalCostBrl: z.number(),
  totalResultBrl: z.number(),
});

export const financialProjectionSchema = z
  .object({
    status: z.enum(['AVAILABLE', 'UNAVAILABLE']),
    basisMonths: z.array(z.string().regex(/^\d{4}-\d{2}$/)).max(3),
    horizonMonths: z.literal(3),
    method: z.string(),
    reason: z.string().nullable(),
    scenarios: z.array(financialProjectionScenarioSchema).max(3),
  })
  .superRefine((projection, context) => {
    const expected = projection.status === 'AVAILABLE' ? 3 : 0;
    if (projection.scenarios.length !== expected) {
      context.addIssue({
        code: 'custom',
        path: ['scenarios'],
        message: `projecao ${projection.status} exige ${expected} cenarios`,
      });
    }
  });
export type FinancialProjection = z.infer<typeof financialProjectionSchema>;

export const controlCenterPaymentExceptionSchema = z.object({
  paymentId: z.uuid(),
  gateway: z.string(),
  status: z.string(),
  amountBrl: z.number(),
  occurredAt: z.string(),
  receivedAt: z.string(),
});
export type ControlCenterPaymentException = z.infer<typeof controlCenterPaymentExceptionSchema>;

export const controlCenterCostDistributionSchema = z.object({
  samples: z.number().int().nonnegative(),
  total: z.number().nonnegative(),
  mean: z.number().nonnegative(),
  median: z.number().nonnegative(),
  p90: z.number().nonnegative(),
  p95: z.number().nonnegative(),
  cdf: z.array(
    z.object({ percentile: z.number().min(0).max(100), value: z.number().nonnegative() }),
  ),
  meanConfidence95: z
    .object({ lower: z.number().nonnegative(), upper: z.number().nonnegative() })
    .nullable(),
});
export type ControlCenterCostDistribution = z.infer<typeof controlCenterCostDistributionSchema>;

export const controlCenterCostIntelligenceSchema = z.object({
  windowDays: z.number().int().positive(),
  activeUserDays: z.number().int().nonnegative(),
  aiCostPerActiveUser: controlCenterCostDistributionSchema.nullable(),
  aiCostPerUserDay: controlCenterMetricSchema,
  whatsappUnitsPerActiveUser: controlCenterCostDistributionSchema.nullable(),
  whatsappUnitsTotal: z.number().int().nonnegative(),
  unpricedAiJobs: z.number().int().nonnegative(),
});
export type ControlCenterCostIntelligence = z.infer<typeof controlCenterCostIntelligenceSchema>;

export const controlCenterFinanceResponseSchema = z.object({
  data: z.object({
    activeSubscriptions: controlCenterMetricSchema,
    contractedMrr: controlCenterMetricSchema,
    aiCost: controlCenterMetricSchema,
    aiCostPerActiveUser: controlCenterMetricSchema,
    whatsappCost: controlCenterMetricSchema,
    infrastructureCost: controlCenterMetricSchema,
    receivedRevenue: controlCenterMetricSchema,
    partnerDistribution: controlCenterMetricSchema,
    customerAcquisitionCost: controlCenterMetricSchema,
    revenueAtRisk30d: controlCenterMetricSchema,
    entryCohorts: z.array(controlCenterEntryCohortSchema),
    suppressedCohorts: z.number().int().nonnegative(),
    renewalCalendar: z.array(controlCenterRenewalSliceSchema),
    subscriptionsAtRisk: z.array(controlCenterRenewalRiskSchema),
    churnByReason: z.array(controlCenterChurnReasonSchema),
    mrrByPlan: z.array(controlCenterPlanRevenueSchema),
    aiCostByModel: z.array(controlCenterAiModelCostSchema),
    totalExpense: controlCenterMetricSchema,
    expensePerActiveUser: controlCenterMetricSchema,
    costByCategory: z.array(controlCenterCostByCategorySchema),
    costByMonth: z.array(controlCenterCostByMonthSchema),
    costIntelligence: controlCenterCostIntelligenceSchema,

    receivedRevenueByMonth: z.array(controlCenterReceivedByMonthSchema),
    projection: financialProjectionSchema,
    delinquencyRate: controlCenterMetricSchema,
    averageSettlementDays: controlCenterMetricSchema,
    gatewayFee: controlCenterMetricSchema,
    gatewayFeePercent: controlCenterMetricSchema,
    paymentExceptions: z.array(controlCenterPaymentExceptionSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterFinanceResponse = z.infer<typeof controlCenterFinanceResponseSchema>;

export const controlCenterAuditEventSchema = z.object({
  id: z.number().int().nonnegative(),
  actorId: z.uuid(),
  subjectId: z.uuid(),
  action: z.string(),
  entityType: z.string(),
  entityId: z.uuid(),
  createdAt: z.iso.datetime(),
});

export const controlCenterComplianceResponseSchema = z.object({
  data: z.object({
    activeConsents: controlCenterMetricSchema,
    revokedConsents: controlCenterMetricSchema,
    auditedHealthReads: controlCenterMetricSchema,
    privacyRequests: controlCenterMetricSchema,
    recentAuditEvents: z.array(controlCenterAuditEventSchema),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterComplianceResponse = z.infer<typeof controlCenterComplianceResponseSchema>;

export const destructiveActionDeniedSchema = z.object({
  code: z.literal('STEP_UP_REQUIRED_NOT_IMPLEMENTED'),
  status: z.literal('UNAVAILABLE'),
  message: z.string(),
});
export type DestructiveActionDenied = z.infer<typeof destructiveActionDeniedSchema>;

export const controlCenterScriptKindSchema = z.enum(['CRON', 'ROUTINE', 'TERMINAL', 'HOST_TIMER']);
export type ControlCenterScriptKind = z.infer<typeof controlCenterScriptKindSchema>;

export const controlCenterScriptRunStateSchema = z.enum([
  'QUEUED',
  'RUNNING',
  'COMPLETED',
  'FAILED',
]);
export type ControlCenterScriptRunState = z.infer<typeof controlCenterScriptRunStateSchema>;

export const controlCenterScriptSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string(),
  description: z.string(),
  kind: controlCenterScriptKindSchema,
  schedule: z.string().nullable(),
  runEffect: z.string().nullable(),
  runnable: z.boolean(),
  command: z.string().nullable(),
  notRunnableReason: z.string().nullable(),
  lastRun: z
    .object({
      state: controlCenterScriptRunStateSchema,
      at: z.iso.datetime().nullable(),
      summary: z.string().nullable(),
    })
    .nullable(),
  targetable: z.boolean().optional(),
  params: z
    .array(
      z.object({
        token: z.string(),
        label: z.string(),
        hint: z.string().optional(),
        kind: z.enum(['STUDENT', 'ACTOR', 'UUID', 'PHONE', 'EMAIL', 'TEXT', 'CHOICE', 'FLAG']),
        required: z.boolean(),
        template: z.string().optional(),
        options: z.array(z.string()).optional(),
      }),
    )
    .optional(),
  nextRunAt: z.iso.datetime().nullable().optional(),
  lastAutoRun: z
    .object({
      state: controlCenterScriptRunStateSchema,
      at: z.iso.datetime().nullable(),
      summary: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type ControlCenterScript = z.infer<typeof controlCenterScriptSchema>;

export const controlCenterScriptHistoryItemSchema = z.object({
  at: z.iso.datetime(),
  scriptId: z.string(),
  scriptName: z.string(),
  kind: controlCenterScriptKindSchema,
  status: z.enum(['ENQUEUED', 'COMPLETED']),
  actorName: z.string().nullable(),
  targets: z.number().int().nullable().optional(),
});
export type ControlCenterScriptHistoryItem = z.infer<typeof controlCenterScriptHistoryItemSchema>;

export const controlCenterScriptsResponseSchema = z.object({
  data: z.object({
    scripts: z.array(controlCenterScriptSchema),
    history: z.array(controlCenterScriptHistoryItemSchema).optional(),
    actorId: z.uuid().optional(),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterScriptsResponse = z.infer<typeof controlCenterScriptsResponseSchema>;

export const controlCenterScriptRunInputSchema = z.object({
  userIds: z
    .array(z.uuid())
    .min(1, { error: 'Escolha ao menos um aluno.' })
    .max(50, { error: 'No máximo 50 alunos por execução.' })
    .optional(),
});
export type ControlCenterScriptRunInput = z.infer<typeof controlCenterScriptRunInputSchema>;

export const controlCenterScriptTargetsResponseSchema = z.object({
  data: z.object({
    students: z.array(
      z.object({
        id: z.uuid(),
        name: z.string().nullable(),
        eligible: z.boolean(),
      }),
    ),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterScriptTargetsResponse = z.infer<
  typeof controlCenterScriptTargetsResponseSchema
>;

export const controlCenterScriptRunResponseSchema = z.object({
  data: z.object({
    id: z.string(),
    status: z.enum(['ENQUEUED', 'COMPLETED']),
    message: z.string(),
  }),
  meta: controlCenterMetaSchema,
});
export type ControlCenterScriptRunResponse = z.infer<typeof controlCenterScriptRunResponseSchema>;
