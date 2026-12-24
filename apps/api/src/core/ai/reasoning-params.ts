import type { ReasoningEffort, TierRoute } from './ai.types';

const ANTHROPIC_BUDGET_THINKING = /^claude-(?:3|(?:opus|sonnet|haiku)-4-[0-5])/i;
const ANTHROPIC_SAMPLING = /^claude-(?:3|(?:opus|sonnet|haiku)-4-[0-6])/i;
const OPENAI_REASONING = /^(?:o\d|gpt-5|gpt-6)/i;
const MIN_ANSWER_TOKENS = 4_096;

const THINKING_BUDGET: Readonly<Record<ReasoningEffort, number>> = {
  low: 2_048,
  medium: 8_192,
  high: 16_384,
  max: 32_768,
};

const OPENAI_EFFORT: Readonly<Record<ReasoningEffort, 'low' | 'medium' | 'high'>> = {
  low: 'low',
  medium: 'medium',
  high: 'high',
  max: 'high',
};

export function supportsReasoning({ vendor, model }: Pick<TierRoute, 'vendor' | 'model'>): boolean {
  return vendor !== 'OPENAI' || OPENAI_REASONING.test(model);
}

export function willReason(route: TierRoute): boolean {
  return route.reasoningEffort !== undefined && supportsReasoning(route);
}

export interface GenerationInput {
  model: string;
  maxOutputTokens: number;
  temperature: number;
  reasoningEffort?: ReasoningEffort;
}

export function anthropicGeneration(input: GenerationInput): Record<string, unknown> {
  const { model, maxOutputTokens, temperature, reasoningEffort } = input;
  if (!reasoningEffort) {
    return {
      max_tokens: maxOutputTokens,
      ...(ANTHROPIC_SAMPLING.test(model) ? { temperature } : {}),
    };
  }
  if (ANTHROPIC_BUDGET_THINKING.test(model)) {
    const budget = THINKING_BUDGET[reasoningEffort];
    return {
      max_tokens: Math.max(maxOutputTokens, budget + MIN_ANSWER_TOKENS),
      thinking: { type: 'enabled', budget_tokens: budget },
    };
  }
  return {
    max_tokens: maxOutputTokens,
    thinking: { type: 'adaptive' },
    output_config: { effort: reasoningEffort },
  };
}

export function openAiGeneration(input: GenerationInput): Record<string, unknown> {
  const { model, maxOutputTokens, temperature, reasoningEffort } = input;
  const reasoningModel = OPENAI_REASONING.test(model);
  return {
    max_completion_tokens: maxOutputTokens,
    ...(reasoningModel
      ? reasoningEffort
        ? { reasoning_effort: OPENAI_EFFORT[reasoningEffort] }
        : {}
      : { temperature }),
  };
}
