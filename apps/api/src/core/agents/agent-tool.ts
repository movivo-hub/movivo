import { z, type ZodType } from 'zod';

import type { ToolSpec } from '../ai/ai.types';

export type ToolEffect = 'READ' | 'WRITE' | 'CONFIRM';

export type ToolOutcome =
  'DONE' | 'INFO' | 'ASKED' | 'PENDING_CONFIRMATION' | 'ALREADY_DONE' | 'FORWARDED';

export type ToolRefusal =
  'NAO_ENCONTRADO' | 'FORA_DO_PRAZO' | 'INVALIDO' | 'LIMITE' | 'NEGADO' | 'FALHOU';

export type ToolFacts = Readonly<Record<string, string | number | boolean>>;

export interface ToolResult {
  status: ToolOutcome | ToolRefusal;
  facts: ToolFacts;
  literal?: string;
  confirmation?: string;
  forwarded?: boolean;
}

export interface ToolContext {
  userId: string;
  correlationId: string;
  today: string;
  now: Date;
  timezone: string | null;
  currentMessage: string;
  pendingText?: string;
}

export interface AgentTool<I = unknown> {
  name: string;
  description: string;
  input: ZodType<I>;
  effect: ToolEffect;
  asks?: boolean;
  taints?: boolean;
  dailyLimit?: number;
  repeatWindowSeconds?: number;
  resultChars?: number;
  quotedNumbers?: (input: I) => readonly number[];
  perform(context: ToolContext, input: I): Promise<ToolResult>;
}

export function defineAgentTool<I>(tool: AgentTool<I>): AgentTool {
  return tool as unknown as AgentTool;
}

export function toolSpecOf(tool: AgentTool): ToolSpec {
  const { $schema: _schema, ...parameters } = z.toJSONSchema(tool.input) as Record<string, unknown>;
  return { name: tool.name, description: tool.description, parameters };
}

export function refused(status: ToolRefusal, reason?: string): ToolResult {
  return { status, facts: reason ? { motivo: reason } : {} };
}
