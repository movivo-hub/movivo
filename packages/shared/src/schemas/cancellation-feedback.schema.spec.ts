import { describe, expect, it } from 'vitest';

import {
  CANCELLATION_REASON_LABELS,
  CANCELLATION_REASONS,
  cancelSubscriptionBodySchema,
  cancellationFeedbackSchema,
  controlCenterCancellationsResponseSchema,
} from './cancellation-feedback.schema';

describe('motivo do cancelamento', () => {
  it('tem um rótulo sem travessão para cada motivo', () => {
    for (const reason of CANCELLATION_REASONS) {
      expect(CANCELLATION_REASON_LABELS[reason]).toBeTruthy();
      expect(CANCELLATION_REASON_LABELS[reason]).not.toMatch(/[—–]/);
    }
  });

  it('aplica os padrões do formulário e recusa campos extras', () => {
    expect(cancellationFeedbackSchema.parse({ reason: 'PRICE' })).toEqual({
      reason: 'PRICE',
      details: '',
      contactOk: false,
    });
    expect(
      cancellationFeedbackSchema.parse({
        reason: 'OTHER',
        details: '  mudei de cidade  ',
        contactOk: true,
      }),
    ).toEqual({ reason: 'OTHER', details: 'mudei de cidade', contactOk: true });
    expect(cancellationFeedbackSchema.safeParse({ reason: 'NOPE' }).success).toBe(false);
    expect(cancellationFeedbackSchema.safeParse({ reason: 'PRICE', extra: 1 }).success).toBe(false);
    expect(
      cancellationFeedbackSchema.safeParse({ reason: 'PRICE', details: 'x'.repeat(501) }).success,
    ).toBe(false);
  });

  it('aceita o cancelamento com ou sem o motivo, que é opcional', () => {
    expect(cancelSubscriptionBodySchema.parse({})).toEqual({});
    expect(
      cancelSubscriptionBodySchema.parse({ feedback: { reason: 'NO_TIME' } }).feedback?.reason,
    ).toBe('NO_TIME');
  });

  it('valida a resposta do painel de cancelamentos', () => {
    const parsed = controlCenterCancellationsResponseSchema.safeParse({
      data: {
        periodDays: 30,
        cancellations: 2,
        answered: 1,
        contactOk: 1,
        reasons: [{ reason: 'PRICE', label: CANCELLATION_REASON_LABELS.PRICE, count: 1 }],
        contacts: [
          {
            userId: '3f1c2a4e-8b7d-4c6a-9e2f-1a2b3c4d5e6f',
            name: null,
            reason: 'PRICE',
            label: CANCELLATION_REASON_LABELS.PRICE,
            details: '',
            plan: null,
            canceledAt: '2026-12-01T12:00:00.000Z',
          },
        ],
      },
      meta: {
        generatedAt: '2026-12-01T12:00:00.000Z',
        timezone: 'America/Sao_Paulo',
        dataQuality: [],
      },
    });
    expect(parsed.error?.issues ?? []).toEqual([]);
  });
});
