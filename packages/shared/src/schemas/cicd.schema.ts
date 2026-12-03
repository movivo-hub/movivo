import { z } from 'zod';

import { controlCenterMetaSchema } from './control-center.schema';

export const DISPATCHABLE_WORKFLOWS = ['deploy.yml'] as const;

export const workflowRunSchema = z.object({
  id: z.number().int(),
  workflow: z.string(),
  workflowFile: z.string(),
  title: z.string(),
  branch: z.string().nullable(),
  sha: z.string(),
  event: z.string(),
  actor: z.string().nullable(),
  status: z.string(),
  conclusion: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  updatedAt: z.string(),
  url: z.string(),
});
export type WorkflowRun = z.infer<typeof workflowRunSchema>;

export const cicdResponseSchema = z.object({
  data: z.object({
    configured: z.boolean(),
    repository: z.string().nullable(),
    problem: z.string().nullable(),
    runningRevision: z.string(),
    runs: z.array(workflowRunSchema),
    workflows: z.array(
      z.object({
        id: z.number().int(),
        name: z.string(),
        file: z.string(),
        dispatchable: z.boolean(),
      }),
    ),
    canDeploy: z.boolean(),
  }),
  meta: controlCenterMetaSchema,
});
export type CicdResponse = z.infer<typeof cicdResponseSchema>;

export const cicdDispatchInputSchema = z.object({
  workflow: z.enum(DISPATCHABLE_WORKFLOWS),
  ref: z
    .string()
    .regex(/^[\w./-]{1,100}$/)
    .default('main'),
});
export type CicdDispatchInput = z.input<typeof cicdDispatchInputSchema>;

export const cicdActionResponseSchema = z.object({
  data: z.object({ message: z.string() }),
  meta: controlCenterMetaSchema,
});
