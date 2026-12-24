import type { ReasoningEffort, TierRoute } from './ai.types';
import { supportsReasoning } from './reasoning-params';

export interface ReasoningLimits {
  maxOutputTokens: number;
  timeoutMs: number;
  capsTimeout?: boolean;
}

export const REASONING_LIMITS: ReasoningLimits = {
  maxOutputTokens: 48_000,
  timeoutMs: 20 * 60_000,
};

export const CHAT_REASONING_LIMITS: ReasoningLimits = {
  maxOutputTokens: 8_000,
  timeoutMs: 60_000,
  capsTimeout: true,
};

export function withReasoning(
  route: TierRoute,
  effort: ReasoningEffort,
  limits: ReasoningLimits = REASONING_LIMITS,
): TierRoute {
  if (!supportsReasoning(route)) {
    return limits.capsTimeout
      ? { ...route, timeoutMs: Math.min(route.timeoutMs, limits.timeoutMs) }
      : route;
  }
  return {
    ...route,
    reasoningEffort: effort,
    maxOutputTokens: Math.max(route.maxOutputTokens, limits.maxOutputTokens),
    timeoutMs: limits.capsTimeout ? limits.timeoutMs : Math.max(route.timeoutMs, limits.timeoutMs),
  };
}

export function forCorrection(route: TierRoute): TierRoute {
  return route.reasoningEffort ? { ...route, reasoningEffort: 'low' } : route;
}

export function chatReasoning(effort: ReasoningEffort): {
  reasoningEffort: ReasoningEffort;
  reasoningLimits: ReasoningLimits;
} {
  return { reasoningEffort: effort, reasoningLimits: CHAT_REASONING_LIMITS };
}
