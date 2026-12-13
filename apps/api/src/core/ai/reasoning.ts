import type { ReasoningEffort, TierRoute } from './ai.types';

export const REASONING_LIMITS = {
  maxOutputTokens: 48_000,
  timeoutMs: 20 * 60_000,
} as const;

export function withReasoning(route: TierRoute, effort: ReasoningEffort): TierRoute {
  return {
    ...route,
    reasoningEffort: effort,
    maxOutputTokens: Math.max(route.maxOutputTokens, REASONING_LIMITS.maxOutputTokens),
    timeoutMs: Math.max(route.timeoutMs, REASONING_LIMITS.timeoutMs),
  };
}
