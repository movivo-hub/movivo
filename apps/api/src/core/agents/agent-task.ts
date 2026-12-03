import { createHash } from 'node:crypto';

import { z, type ZodType } from 'zod';

import type { MethodologyDomain, MethodologyParameters } from '@movivo/shared';

import type { ModelTier } from '../ai/ai.types';

export type { MethodologyDomain };

export type StateSlice =
  | 'identity'
  | 'goals'
  | 'availability'
  | 'restrictions'
  | 'preferences'
  | 'training'
  | 'nutrition'
  | 'body'
  | 'bodyComposition'
  | 'adherence'
  | 'safety'
  | 'recentDecisions'
  | 'followUp'
  | 'cycle'
  | 'memory'
  | 'conversation'
  | 'observations'
  | 'commitments'
  | 'outreach'
  | 'dayDigests';

export interface Violation {
  path: string;
  message: string;
}

export interface ValidationContext {
  state: Record<string, unknown>;
  methodology: Partial<Record<MethodologyDomain, MethodologyParameters>>;
}

export type Validator<I, O> = (
  input: I,
  output: O,
  context: ValidationContext,
) => Violation[] | Promise<Violation[]>;

export interface AgentTask<I, O> {
  id: string;
  role: string;
  instructions: string;
  tier: ModelTier;
  methodology: readonly MethodologyDomain[];
  state: readonly StateSlice[];
  input: ZodType<I>;
  output: ZodType<O>;
  validators: readonly Validator<I, O>[];
  maxCorrectionRounds: number;
  promptVersion: string;
}

export type AgentTaskDefinition<I, O> = Omit<AgentTask<I, O>, 'promptVersion'>;

export function defineAgentTask<I, O>(definition: AgentTaskDefinition<I, O>): AgentTask<I, O> {
  const schema = JSON.stringify(z.toJSONSchema(definition.output, { unrepresentable: 'any' }));
  const promptVersion = createHash('sha256')
    .update(`${definition.role}\n---\n${definition.instructions}\n---\n${schema}`)
    .digest('hex')
    .slice(0, 16);
  return { ...definition, promptVersion };
}
