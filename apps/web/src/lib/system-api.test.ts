import { aiQualityResponseSchema, behaviorFlagsResponseSchema } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const api = vi.hoisted(() => ({ call: vi.fn() }));
vi.mock('./marketing-api', () => api);

import { getAiQuality, getBehaviorFlags, setBehaviorFlags } from './system-api';

beforeEach(() => api.call.mockReset());

describe('chaves de comportamento no cliente do painel', () => {
  it('lê as chaves em vigor', () => {
    const signal = new AbortController().signal;

    getBehaviorFlags(signal);

    expect(api.call).toHaveBeenCalledWith(
      'GET',
      'system/behavior-flags',
      behaviorFlagsResponseSchema,
      undefined,
      signal,
    );
  });

  it('envia só a chave trocada', () => {
    setBehaviorFlags({ conversationQuality: 'v2' });

    expect(api.call).toHaveBeenCalledWith(
      'PUT',
      'system/behavior-flags',
      behaviorFlagsResponseSchema,
      { conversationQuality: 'v2' },
    );
  });
});

describe('qualidade da IA no cliente do painel', () => {
  it('pede o período escolhido', () => {
    getAiQuality(90);

    expect(api.call).toHaveBeenCalledWith(
      'GET',
      'system/ai-quality?days=90',
      aiQualityResponseSchema,
      undefined,
      undefined,
    );
  });
});
