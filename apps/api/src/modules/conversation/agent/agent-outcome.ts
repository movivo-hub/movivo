import type { ToolEffects } from '../../../core/agents/tool-agent-runner';
import { lightTalkOf } from '../model-policy';
import type { RouteItem } from '../route-task';

export const AGENT_INTENT = 'AGENT';
export const ROUTES_RETRY_LIMIT_MS = 60_000;

export function canRetryWithRoutes(effects: ToolEffects, elapsedMs: number): boolean {
  return effects.writesAttempted === 0 && elapsedMs < ROUTES_RETRY_LIMIT_MS;
}

export function heldSignals(
  items: readonly RouteItem[],
  signals: readonly string[],
): readonly string[] {
  return lightTalkOf(items) ? [] : signals;
}

export function agentStatusOf(
  effects: ToolEffects,
): 'ASKED' | 'ESCALATED' | 'EXECUTED' | 'ANSWERED' {
  if (effects.asked) return 'ASKED';
  if (effects.forwarded) return 'ESCALATED';
  return effects.writesCompleted > 0 ? 'EXECUTED' : 'ANSWERED';
}

const QUESTION = /[^.!?\n]*\?+[ \t]*/g;

export function withoutQuestions(text: string): string {
  return text
    .replace(QUESTION, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
