import { z } from 'zod';

import { planPhaseSchema, planSessionSchema, type PlanSession } from '@movivo/shared';

import type { Violation } from '../../../core/agents/agent-task';

export const blockOutputSchema = z.object({
  summary: z.string().trim().min(1).max(600),
  phases: z.array(planPhaseSchema).min(1).max(4),
  sessions: z.array(planSessionSchema).min(1).max(7),
  notes: z.array(z.string().trim().min(1).max(300)).max(6),
});
export type BlockOutput = z.infer<typeof blockOutputSchema>;

export function totalFrequency(sessions: readonly PlanSession[]): number {
  return sessions.reduce((sum, s) => sum + s.weeklyFrequency, 0);
}

export const combinedSlotSchema = z.object({
  sessions: z.number().int().min(1).max(7),
  maxMinutes: z.number().int().min(10).max(170),
});
export type CombinedSlot = z.infer<typeof combinedSlotSchema>;

export function combinedSlotViolations(
  combined: CombinedSlot | undefined,
  sessions: readonly PlanSession[],
): Violation[] {
  if (!combined) return [];
  const short = totalFrequency(sessions.filter((s) => s.estimatedMinutes <= combined.maxMinutes));
  return short >= combined.sessions
    ? []
    : [
        {
          path: 'sessions',
          message: `${combined.sessions} sessão(ões) por semana dividem a janela com a outra modalidade e precisam de até ${combined.maxMinutes} min; veio ${short}`,
        },
      ];
}

export const COMBINED_SLOT_RULE =
  'SESSÃO COMBINADA: se "combined" vier preenchido, "combined.sessions" das sessões da semana (soma de weeklyFrequency) vão dividir a mesma janela com a outra modalidade, uma em seguida da outra. Monte essas sessões com chave própria e estimatedMinutes de no máximo "combined.maxMinutes"; as demais seguem "minutesPerSession".';
