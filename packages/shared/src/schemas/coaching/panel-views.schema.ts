import { z } from 'zod';

import { medicalExamViewSchema } from '../medical/exam.schema';
import { exceptionDomainSchema } from './council';
import {
  coachingActionTypeSchema,
  exceptionKindSchema,
  exceptionPrioritySchema,
  exceptionStatusSchema,
  reviewUrgencySchema,
  uncertaintySchema,
} from './coaching.schema';
import { modelTierSchema, tierRouteSchema } from './model-tier.schema';

const iso = z.string().min(1);

export const exceptionListItemSchema = z.object({
  id: z.uuid(),
  kind: exceptionKindSchema,
  priority: exceptionPrioritySchema,
  status: exceptionStatusSchema,
  domain: exceptionDomainSchema,
  summary: z.string(),
  createdAt: iso,
  assignedStaffId: z.uuid().nullable(),
  studentId: z.uuid(),
  studentName: z.string().nullable(),
  canResolve: z.boolean(),
  reviewUrgency: reviewUrgencySchema.nullable(),
  autoReleaseAt: iso.nullable(),
  actionType: coachingActionTypeSchema.nullish(),
  source: z.string().max(64).nullish(),
});
export type ExceptionListItem = z.infer<typeof exceptionListItemSchema>;
export const exceptionListResponseSchema = z.array(exceptionListItemSchema);

export const exceptionScopeSchema = z.enum(['QUEUE', 'ALERTS']);
export type ExceptionScope = z.infer<typeof exceptionScopeSchema>;

export const QUEUE_EXCEPTION_KINDS = ['PROTOCOL_REVIEW', 'DECISION_FAILURE'] as const;

export function exceptionScopeOf(kind: string): ExceptionScope {
  return (QUEUE_EXCEPTION_KINDS as readonly string[]).includes(kind) ? 'QUEUE' : 'ALERTS';
}

const countsSchema = z.object({
  open: z.number().int().nonnegative(),
  urgent: z.number().int().nonnegative(),
});
export const exceptionsSummarySchema = countsSchema.extend({
  queue: countsSchema,
  alerts: countsSchema,
  unread: z.number().int().nonnegative().default(0),
  readAt: z.iso.datetime().nullable().default(null),
});
export type ExceptionsSummary = z.infer<typeof exceptionsSummarySchema>;

export const anamnesisAnswersViewSchema = z.object({
  studentName: z.string().nullable().optional(),
  submittedAt: iso.nullable(),
  flow: z.enum(['INITIAL', 'COMPLEMENTARY']),
  steps: z.array(
    z.object({
      step: z.number().int().min(1).max(9),
      title: z.string(),
      data: z.record(z.string(), z.unknown()),
    }),
  ),
});
export type AnamnesisAnswersView = z.infer<typeof anamnesisAnswersViewSchema>;

const proposalViewSchema = z.object({
  id: z.uuid(),
  actionType: z.string(),
  action: z.record(z.string(), z.unknown()),
  rationale: z.array(z.string()),
  evidence: z.array(z.string()),
  assumptions: z.array(z.string()),
  uncertainty: uncertaintySchema,
  expectedOutcome: z.string(),
  status: z.string(),
});

export const exceptionDetailSchema = z.object({
  case: exceptionListItemSchema.omit({ studentId: true, studentName: true }).extend({
    userId: z.uuid(),
    resolution: z.record(z.string(), z.unknown()).nullable(),
    resolvedAt: iso.nullable(),
    subject: z.record(z.string(), z.string()).optional(),
  }),
  exerciseNames: z.record(z.string(), z.string()).nullish(),
  student: z
    .object({ id: z.uuid(), name: z.string().nullable(), timezone: z.string().nullable() })
    .nullable(),
  proposal: proposalViewSchema.nullable(),
  decision: z
    .object({
      id: z.uuid(),
      verdict: z.string(),
      reasons: z.array(z.string()),
      decidedBy: z.string(),
    })
    .nullable(),
  safety: z
    .object({
      id: z.uuid(),
      kind: z.string(),
      severity: z.string(),
      scope: z.string(),
      evidence: z.string(),
      status: z.string(),
      canResolve: z.boolean(),
    })
    .nullable(),
  state: z.record(z.string(), z.unknown()),
  exam: medicalExamViewSchema.nullish(),
  swapContext: z
    .object({
      sessionTitle: z.string().nullable(),
      reason: z.string().nullable(),
      scope: z.enum(['NEXT_SESSION', 'PLAN']).nullable(),
    })
    .nullish(),
  conversation: z
    .object({
      caseAt: iso,
      messages: z.array(
        z.object({
          id: z.uuid(),
          direction: z.string(),
          origin: z.string().nullable(),
          content: z.string(),
          createdAt: iso,
          afterCase: z.boolean(),
        }),
      ),
    })
    .nullish(),
});
export type ExceptionDetail = z.infer<typeof exceptionDetailSchema>;

export const swapOptionsResponseSchema = z.object({
  fromExerciseId: z.string(),
  fromName: z.string(),
  options: z.array(z.object({ id: z.string(), name: z.string() })),
});
export type SwapOptions = z.infer<typeof swapOptionsResponseSchema>;

export const substituteForCaseRequestSchema = z.object({ toExerciseId: z.string().min(1).max(80) });

export const exceptionDecisionsResponseSchema = z.array(
  z.object({
    proposalId: z.uuid(),
    action: z.string(),
    rationale: z.array(z.string()),
    assumptions: z.array(z.string()),
    uncertainty: z.string(),
    verdict: z.string().nullable(),
    decidedBy: z.string().nullable(),
    reasons: z.array(z.string()).nullable(),
    command: z.string().nullable(),
    createdAt: iso,
  }),
);
export type ExceptionDecision = z.infer<typeof exceptionDecisionsResponseSchema>[number];

export const exceptionActionResponseSchema = z.object({
  id: z.uuid(),
  status: z.string(),
});

export const exceptionExamFileSchema = z.object({
  mediaType: z.string(),
  base64: z.string(),
});

export const agentsOverviewSchema = z.object({
  tasks: z.array(
    z.object({
      id: z.string(),
      tier: modelTierSchema,
      promptVersion: z.string(),
      cases: z.number().int(),
      lastEval: z
        .object({
          passed: z.boolean(),
          casesPassed: z.number().int(),
          casesTotal: z.number().int(),
          finishedAt: iso,
          costBrl: z.number(),
          current: z.boolean(),
        })
        .nullable(),
    }),
  ),
  tiers: z.array(
    z.object({
      tier: modelTierSchema,
      source: z.enum(['PAINEL', 'PADRÃO']),
      routes: z.array(tierRouteSchema),
    }),
  ),
});
export type AgentsOverview = z.infer<typeof agentsOverviewSchema>;

export const agentCostsSchema = z.object({
  days: z.number().int(),
  totalBrl: z.number(),
  students: z.number().int(),
  avgPerStudentBrl: z.number(),
  byTask: z.array(
    z.object({
      taskId: z.string(),
      calls: z.number().int(),
      failed: z.number().int(),
      costBrl: z.number(),
      avgLatencyMs: z.number(),
    }),
  ),
  byStudent: z.array(
    z.object({
      userId: z.uuid().nullable(),
      name: z.string().nullable(),
      calls: z.number().int(),
      costBrl: z.number(),
    }),
  ),
});
export type AgentCosts = z.infer<typeof agentCostsSchema>;
