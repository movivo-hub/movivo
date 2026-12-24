import { describe, expect, it } from 'vitest';

import { anthropicGeneration, openAiGeneration } from './reasoning-params';

const base = { maxOutputTokens: 48_000, temperature: 0.3 };

describe('parâmetros de raciocínio da Anthropic', () => {
  it('modelos atuais usam thinking adaptativo com o esforço, sem temperature', () => {
    for (const model of ['claude-sonnet-5-5', 'claude-opus-5-5', 'claude-sonnet-4-6']) {
      expect(anthropicGeneration({ ...base, model, reasoningEffort: 'medium' })).toEqual({
        max_tokens: 48_000,
        thinking: { type: 'adaptive' },
        output_config: { effort: 'medium' },
      });
    }
  });

  it('modelos até a 4.5 usam orçamento de thinking abaixo do max_tokens', () => {
    expect(
      anthropicGeneration({ ...base, model: 'claude-sonnet-4-5', reasoningEffort: 'high' }),
    ).toEqual({ max_tokens: 48_000, thinking: { type: 'enabled', budget_tokens: 16_384 } });
    expect(
      anthropicGeneration({
        model: 'claude-haiku-4-5-20251001',
        maxOutputTokens: 4_000,
        temperature: 0.3,
        reasoningEffort: 'low',
      }),
    ).toEqual({ max_tokens: 6_144, thinking: { type: 'enabled', budget_tokens: 2_048 } });
  });

  it('sem raciocínio, temperature só vai para quem aceita', () => {
    expect(anthropicGeneration({ ...base, model: 'claude-sonnet-4-6' })).toEqual({
      max_tokens: 48_000,
      temperature: 0.3,
    });
    expect(anthropicGeneration({ ...base, model: 'claude-opus-5-5' })).toEqual({
      max_tokens: 48_000,
    });
  });
});

describe('parâmetros de raciocínio da OpenAI', () => {
  it('modelos de raciocínio recebem o esforço e nunca temperature', () => {
    expect(openAiGeneration({ ...base, model: 'gpt-6.1-sol', reasoningEffort: 'medium' })).toEqual({
      max_completion_tokens: 48_000,
      reasoning_effort: 'medium',
    });
    expect(openAiGeneration({ ...base, model: 'o4-mini', reasoningEffort: 'max' })).toEqual({
      max_completion_tokens: 48_000,
      reasoning_effort: 'high',
    });
    expect(openAiGeneration({ ...base, model: 'gpt-5.2' })).toEqual({
      max_completion_tokens: 48_000,
    });
  });

  it('modelo sem raciocínio ignora o esforço e mantém temperature', () => {
    expect(openAiGeneration({ ...base, model: 'gpt-4.1', reasoningEffort: 'high' })).toEqual({
      max_completion_tokens: 48_000,
      temperature: 0.3,
    });
  });
});
