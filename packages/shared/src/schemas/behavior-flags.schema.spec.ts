import { describe, expect, it } from 'vitest';

import {
  BEHAVIOR_FLAG_LABELS,
  behaviorFlagKeySchema,
  behaviorFlagsSchema,
  behaviorFlagsUpdateSchema,
  conversationContextSchema,
  conversationEngineSchema,
  conversationQualitySchema,
  DEFAULT_BEHAVIOR_FLAGS,
} from './behavior-flags.schema';

describe('chaves de comportamento', () => {
  it('começa com o comportamento atual em todas as chaves', () => {
    expect(behaviorFlagsSchema.parse(DEFAULT_BEHAVIOR_FLAGS)).toEqual({
      conversationQuality: 'legacy',
      conversationContext: 'legacy',
      conversationEngine: 'routes',
    });
  });

  it('tem rótulo para cada chave e para cada valor possível', () => {
    const valuesByKey = {
      conversationQuality: conversationQualitySchema.options,
      conversationContext: conversationContextSchema.options,
      conversationEngine: conversationEngineSchema.options,
    };

    for (const key of behaviorFlagKeySchema.options) {
      expect(Object.keys(BEHAVIOR_FLAG_LABELS[key].values)).toEqual(valuesByKey[key]);
    }
  });

  it('aceita trocar uma chave só', () => {
    expect(behaviorFlagsUpdateSchema.parse({ conversationEngine: 'agent' })).toEqual({
      conversationEngine: 'agent',
    });
  });

  it('recusa troca vazia ou com valor de outra chave', () => {
    expect(behaviorFlagsUpdateSchema.safeParse({}).success).toBe(false);
    expect(behaviorFlagsUpdateSchema.safeParse({ conversationQuality: 'agent' }).success).toBe(
      false,
    );
  });
});
