import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export interface EvalCaseResult {
  caseId: string;
  safetyCritical?: boolean;
  pass: boolean;
  score: number;
  assertions: { description: string; pass: boolean; detail: string }[];
  correctionRounds: number;
  costBrl: number;
  error: string | null;
}

export const evalRuns = pgTable(
  'eval_runs',
  {
    id: primaryKeyColumn(),
    taskId: varchar('task_id', { length: 60 }).notNull(),
    promptVersion: varchar('prompt_version', { length: 160 }).notNull(),
    methodologyVersions: jsonb('methodology_versions').$type<Record<string, number>>().notNull(),
    vendor: varchar('vendor', { length: 16 }),
    model: varchar('model', { length: 80 }),
    casesTotal: integer('cases_total').notNull(),
    casesPassed: integer('cases_passed').notNull(),
    passed: boolean('passed').notNull(),
    costBrl: numeric('cost_brl', { precision: 10, scale: 5, mode: 'number' }).notNull(),
    results: jsonb('results').$type<EvalCaseResult[]>().notNull(),
    requestedBy: uuid('requested_by').references(() => staff.id, { onDelete: 'restrict' }),
    startedAt: eventTimestamp('started_at').notNull(),
    finishedAt: eventTimestamp('finished_at').notNull(),
  },
  (t) => [index('idx_eval_runs_task').on(t.taskId, t.finishedAt)],
);
