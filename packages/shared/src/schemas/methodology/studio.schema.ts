import { z } from 'zod';

export const methodologyDraftUpdateSchema = z.object({
  parameters: z.record(z.string(), z.record(z.string(), z.unknown())),
  guidance: z.record(z.string(), z.string().max(8_000)),
  justifications: z.record(z.string(), z.string().trim().max(1_000)),
  changeNote: z.string().trim().min(1).max(500),
});
export type MethodologyDraftUpdate = z.infer<typeof methodologyDraftUpdateSchema>;

export const methodologyOpenDraftSchema = z.object({
  fromVersion: z.number().int().positive().optional(),
});

export const methodologyDocumentStatusSchema = z.enum([
  'DRAFT',
  'TESTING',
  'PUBLISHED',
  'SUPERSEDED',
  'DISCARDED',
]);
export type MethodologyDocumentStatus = z.infer<typeof methodologyDocumentStatusSchema>;

export const methodologyDomainSummarySchema = z.object({
  domain: z.string(),
  title: z.string(),
  description: z.string(),
  owner: z.enum(['CREF', 'CRN', 'CREF_CRN']),
  publishedVersion: z.number().nullable(),
  publishedAt: z.string().nullable(),
  openDraft: z
    .object({ id: z.string(), version: z.number(), status: methodologyDocumentStatusSchema })
    .nullable(),
});
export type MethodologyDomainSummary = z.infer<typeof methodologyDomainSummarySchema>;

export const methodologyVersionSummarySchema = z.object({
  id: z.string(),
  version: z.number(),
  status: methodologyDocumentStatusSchema,
  changeNote: z.string(),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
});
export type MethodologyVersionSummary = z.infer<typeof methodologyVersionSummarySchema>;

export const methodologyDocumentSchema = z.object({
  id: z.string(),
  domain: z.string(),
  version: z.number(),
  status: methodologyDocumentStatusSchema,
  parameters: z.record(z.string(), z.record(z.string(), z.unknown())),
  guidance: z.record(z.string(), z.string()),
  justifications: z.record(z.string(), z.string()),
  changeNote: z.string(),
});
export type MethodologyDocumentView = z.infer<typeof methodologyDocumentSchema>;

export const methodologyChangeSchema = z.object({
  path: z.string(),
  label: z.string(),
  before: z.unknown(),
  after: z.unknown(),
});
export type MethodologyChangeView = z.infer<typeof methodologyChangeSchema>;

export const methodologyTestOutcomeSchema = z.object({
  passed: z.boolean(),
  evaluations: z.array(
    z.object({
      taskId: z.string(),
      passed: z.boolean(),
      casesTotal: z.number(),
      casesPassed: z.number(),
      failures: z.array(z.string()).default([]),
    }),
  ),
  unjustified: z.array(z.object({ path: z.string(), label: z.string() })),
});
export type MethodologyTestOutcome = z.infer<typeof methodologyTestOutcomeSchema>;

export const methodologyTestProgressSchema = z.object({
  state: z.enum(['IDLE', 'RUNNING', 'FINISHED', 'FAILED']),
  total: z.number(),
  completed: z.number(),
  currentTask: z.string().nullable(),
  startedAt: z.string().nullable(),
  outcome: methodologyTestOutcomeSchema.nullable(),
  error: z.string().nullable(),
  spentBrl: z.number(),
  stoppedReason: z.string().nullable(),
});
export type MethodologyTestProgress = z.infer<typeof methodologyTestProgressSchema>;

export const methodologyStartTestSchema = z.object({
  budgetBrl: z.number().min(0.1).max(50),
});
export type MethodologyStartTest = z.infer<typeof methodologyStartTestSchema>;

export const methodologyTestEstimateSchema = z.object({
  tasks: z.array(
    z.object({
      taskId: z.string(),
      cases: z.number(),
      estimatedBrl: z.number().nullable(),
    }),
  ),
  estimatedTotalBrl: z.number(),
  unknownTasks: z.number(),
  suggestedBudgetBrl: z.number(),
  model: z.string().nullable(),
});
export type MethodologyTestEstimate = z.infer<typeof methodologyTestEstimateSchema>;
