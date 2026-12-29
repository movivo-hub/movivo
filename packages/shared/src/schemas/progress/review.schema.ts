import { z } from 'zod';

export const weekMetricsSchema = z.object({
  weekStart: z.iso.date(),
  planned: z.number().int().min(0),
  done: z.number().int().min(0),
  missed: z.number().int().min(0),
  upcoming: z.number().int().min(0).default(0),
  unfinished: z.number().int().min(0).default(0),
  ownWorkouts: z.number().int().min(0).default(0),
  keyPlanned: z.number().int().min(0),
  keyDone: z.number().int().min(0),
  load: z.number().min(0),
  avgRpe: z.number().min(0).max(10).nullable(),
  painReports: z.number().int().min(0),
  foodLogDays: z.number().int().min(0).max(7),
  weightKg: z.number().nullable(),
  checkIn: z
    .object({
      energy: z.number().int().min(1).max(5).nullable(),
      sleep: z.number().int().min(1).max(5).nullable(),
      soreness: z.number().int().min(1).max(5).nullable(),
      intensityFeel: z.string().max(80).nullable(),
      barrier: z.string().max(80).nullable(),
      foodDifficulty: z.string().max(80).nullable(),
      stress: z.number().int().min(1).max(5).nullable().optional(),
      motivation: z.number().int().min(1).max(5).nullable().optional(),
      foodWeek: z.string().max(80).nullable().optional(),
      nextWeek: z.string().max(80).nullable().optional(),
      painWhere: z.string().max(80).nullable().optional(),
      win: z.string().max(200).nullable().optional(),
      helpWith: z.string().max(200).nullable().optional(),
    })
    .nullable()
    .optional(),
});
export type WeekMetrics = z.infer<typeof weekMetricsSchema>;

export const reviewSignalKindSchema = z.enum([
  'ADHERENCE_LOW',
  'KEY_SESSIONS_SKIPPED',
  'EFFORT_HIGH',
  'LOAD_SPIKE',
  'WEIGHT_PLATEAU',
  'WEIGHT_WRONG_DIRECTION',
  'WEIGHT_RAPID_CHANGE',
  'NUTRITION_UNDERLOGGED',
  'PAIN_REPORTED',
  'RECOVERY_LOW',
  'BARRIER_REPORTED',
]);
export type ReviewSignalKind = z.infer<typeof reviewSignalKindSchema>;

export const reviewSignalSchema = z.object({
  key: z.string().min(1).max(40),
  kind: reviewSignalKindSchema,
  detail: z.string().min(1).max(300),
});
export type ReviewSignal = z.infer<typeof reviewSignalSchema>;

export const reviewStatusSchema = z.enum(['ON_TRACK', 'ATTENTION', 'OFF_TRACK']);
export type ReviewStatus = z.infer<typeof reviewStatusSchema>;

export const reviewHypothesisSchema = z.object({
  text: z.string().trim().min(1).max(240),
  confidence: z.enum(['LOW', 'MEDIUM']),
  basedOn: z.array(z.string().min(1).max(40)).min(1).max(4),
});
export type ReviewHypothesis = z.infer<typeof reviewHypothesisSchema>;

export const followUpAnalysisSchema = z.object({
  status: z.enum(['OK', 'ATTENTION']),
  findings: z
    .array(
      z.object({
        kind: z.string().regex(/^[a-z][a-z0-9_]{2,39}$/),
        statement: z.string().trim().min(1).max(240),
        basedOn: z.array(z.string().min(1).max(40)).min(1).max(4),
      }),
    )
    .max(3),
  strengths: z.array(z.string().trim().min(1).max(200)).max(2),
  focus: z.string().trim().min(1).max(240),
});
export type FollowUpAnalysis = z.infer<typeof followUpAnalysisSchema>;

export const weeklyReviewRecordSchema = z.object({
  status: reviewStatusSchema,
  summary: z.string().min(1).max(500),
  hypotheses: z.array(reviewHypothesisSchema.extend({ status: z.literal('HYPOTHESIS') })).max(3),
  interventions: z
    .array(
      z.object({
        actionType: z.string().min(1).max(40),
        rationale: z.string().max(400),
        executed: z.boolean().optional(),
      }),
    )
    .max(2),
  analyses: z
    .object({
      recovery: followUpAnalysisSchema.nullable(),
      habits: followUpAnalysisSchema.nullable(),
    })
    .optional(),
  toTell: z.array(z.string().min(1).max(800)).max(2).optional(),
});
export type WeeklyReviewRecord = z.infer<typeof weeklyReviewRecordSchema>;
