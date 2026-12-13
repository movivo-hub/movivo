import { describe, expect, it } from 'vitest';

import type { TierRoute } from './ai.types';
import { REASONING_LIMITS, withReasoning } from './reasoning';

const route = (maxOutputTokens: number, timeoutMs: number): TierRoute => ({
  vendor: 'DEEPSEEK',
  model: 'deepseek-v4-pro',
  maxOutputTokens,
  timeoutMs,
  temperature: 0.3,
  vision: false,
});

describe('withReasoning', () => {
  it('liga o raciocínio e sobe teto de saída e timeout ao mínimo do thinking', () => {
    expect(withReasoning(route(12_000, 120_000), 'high')).toEqual({
      ...route(REASONING_LIMITS.maxOutputTokens, REASONING_LIMITS.timeoutMs),
      reasoningEffort: 'high',
    });
  });

  it('mantém limites da rota que já são maiores', () => {
    const generous = route(64_000, 30 * 60_000);
    expect(withReasoning(generous, 'max')).toEqual({ ...generous, reasoningEffort: 'max' });
  });
});
