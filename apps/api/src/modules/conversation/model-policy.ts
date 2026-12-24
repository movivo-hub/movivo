import type { AgentTask } from '../../core/agents/agent-task';
import type { ModelTier, ReasoningEffort } from '../../core/ai/ai.types';
import { chatReasoning } from '../../core/ai/reasoning';
import { INTENT_CLASS } from './inbound-route';
import type { QuestionTopic } from './question-domains';
import type { RouteItem, RouteOutput } from './route-task';

export type Difficulty = RouteOutput['reasoning'];
export type LightTalk = 'registro' | 'saudacao';

export interface ModelPolicy {
  tier: ModelTier;
  effort: ReasoningEffort | null;
  reason: string;
  deadlineMs: number;
}

export interface PolicyRequest {
  difficulty: Difficulty;
  topics: readonly QuestionTopic[];
  light: LightTalk | null;
  sensitive: boolean;
}

const TECHNICAL: ReadonlySet<QuestionTopic> = new Set([
  'TRAINING',
  'NUTRITION',
  'RECOVERY',
  'HEALTH',
]);
const CAREFUL: ReadonlySet<QuestionTopic> = new Set(['RECOVERY', 'HEALTH']);
const TOPICS_FOR_REASONING_TIER = 2;
const DEADLINE_MS: Readonly<Record<ReasoningEffort | 'none', number>> = {
  none: 40_000,
  low: 40_000,
  medium: 60_000,
  high: 90_000,
  max: 90_000,
};

const policy = (tier: ModelTier, effort: ReasoningEffort | null, kind: string): ModelPolicy => ({
  tier,
  effort,
  reason: `${kind}:${effort ?? 'none'}`,
  deadlineMs: DEADLINE_MS[effort ?? 'none'],
});

export function lightTalkOf(items: readonly RouteItem[]): LightTalk | null {
  return items.every((item) => ['RECORD', 'DISCARD'].includes(INTENT_CLASS[item.intent]))
    ? 'registro'
    : null;
}

export function modelPolicyFor({
  difficulty,
  topics,
  light,
  sensitive,
}: PolicyRequest): ModelPolicy {
  if (light && difficulty === 'none' && !sensitive) return policy('FAST', null, light);
  const technical = topics.filter((topic) => TECHNICAL.has(topic));
  if (difficulty === 'high') {
    return technical.length >= TOPICS_FOR_REASONING_TIER
      ? policy('REASONING', 'high', 'dificil')
      : policy('STANDARD', 'high', 'analise');
  }
  if (sensitive || topics.some((topic) => CAREFUL.has(topic))) {
    return policy('STANDARD', 'medium', 'cuidado');
  }
  if (technical.length > 0) return policy('STANDARD', 'low', 'tecnica');
  return policy('STANDARD', 'low', 'simples');
}

export function withPolicy<I, O>(
  { reasoningEffort: _effort, reasoningLimits: _limits, ...task }: AgentTask<I, O>,
  { tier, effort }: Pick<ModelPolicy, 'tier' | 'effort'>,
): AgentTask<I, O> {
  return { ...task, tier, ...(effort ? chatReasoning(effort) : {}) };
}
