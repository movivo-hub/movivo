import { describe, expect, it } from 'vitest';

import { domainEventPayloadSchema, EVENT_TEXT_MAX_CHARS } from './domain-events.schema';

describe('dados de um evento', () => {
  it('guarda o pedido do aluno por inteiro, até o limite', () => {
    const instruction = 'a'.repeat(EVENT_TEXT_MAX_CHARS);
    expect(domainEventPayloadSchema.safeParse({ instruction }).success).toBe(true);
    expect(domainEventPayloadSchema.safeParse({ instruction: `${instruction}a` }).success).toBe(
      false,
    );
  });
});
