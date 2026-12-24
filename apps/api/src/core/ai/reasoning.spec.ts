import { describe, expect, it } from 'vitest';

import type { TierRoute } from './ai.types';
import { CHAT_REASONING_LIMITS, forCorrection, REASONING_LIMITS, withReasoning } from './reasoning';
import { willReason } from './reasoning-params';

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

  it('no chat, o prazo por tentativa não cresce com a rota', () => {
    expect(withReasoning(route(12_000, 180_000), 'high', CHAT_REASONING_LIMITS)).toEqual({
      ...route(12_000, CHAT_REASONING_LIMITS.timeoutMs),
      reasoningEffort: 'high',
    });
  });

  it('mantém limites da rota que já são maiores', () => {
    const generous = route(64_000, 30 * 60_000);
    expect(withReasoning(generous, 'max')).toEqual({ ...generous, reasoningEffort: 'max' });
  });

  it('modelo que não raciocina fica com os limites da rota e sem esforço', () => {
    const gpt = { ...route(12_000, 180_000), vendor: 'OPENAI' as const, model: 'gpt-4.1' };
    expect(withReasoning(gpt, 'high')).toEqual(gpt);
    expect(withReasoning(gpt, 'low', CHAT_REASONING_LIMITS)).toEqual({
      ...gpt,
      timeoutMs: CHAT_REASONING_LIMITS.timeoutMs,
    });
  });

  it('só raciocina a rota com esforço em modelo que raciocina', () => {
    const effort = { reasoningEffort: 'high' as const };
    const openai = { ...route(1, 1), vendor: 'OPENAI' as const, model: 'gpt-4.1' };
    expect(willReason(route(1, 1))).toBe(false);
    expect(willReason({ ...route(1, 1), ...effort })).toBe(true);
    expect(willReason({ ...openai, ...effort })).toBe(false);
    expect(willReason({ ...openai, ...effort, model: 'gpt-5.1' })).toBe(true);
  });

  it('para corrigir um problema já apontado, pensa pouco; quem não raciocina segue igual', () => {
    const plain = route(4_000, 60_000);
    expect(forCorrection({ ...plain, reasoningEffort: 'high' })).toEqual({
      ...plain,
      reasoningEffort: 'low',
    });
    expect(forCorrection(plain)).toBe(plain);
  });
});
