import { resultDashboardResponseSchema, revenueDashboardResponseSchema } from '@movivo/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { FinanceDashboardService } from './finance-dashboard.service';

const USER = '11111111-1111-4111-8111-111111111111';
const SUB = '22222222-2222-4222-8222-222222222222';
const PAY = '33333333-3333-4333-8333-333333333333';
const EXP = '44444444-4444-4444-8444-444444444444';

function setup(executes: unknown[][]) {
  const queue = [...executes];
  const tx = { execute: vi.fn(async () => queue.shift() ?? []) };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  return { service: new FinanceDashboardService(db as never), tx };
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-11-20T15:00:00Z'));
});
afterEach(() => vi.useRealTimers());

const subscriptionMonths = [
  {
    month: '2026-09',
    mrr: 7990,
    paying: 1,
    new_count: 1,
    new_mrr: 7990,
    canceled: 0,
    churned_mrr: 0,
  },
  {
    month: '2026-10',
    mrr: 14780,
    paying: 2,
    new_count: 1,
    new_mrr: 6790,
    canceled: 0,
    churned_mrr: 0,
  },
  {
    month: '2026-11',
    mrr: 16080,
    paying: 2,
    new_count: 1,
    new_mrr: 7590,
    canceled: 1,
    churned_mrr: 6790,
  },
];

describe('FinanceDashboardService.revenue', () => {
  it('monta receita recorrente, cancelamento, ponte do mês e listas com o nome do aluno', async () => {
    const { service } = setup([
      subscriptionMonths,
      [
        { month: '2026-10', gross: 7990, net: 7590 },
        { month: '2026-11', gross: 15580, net: 14780 },
      ],
      [{ trialing: 4, past_due: 1, past_due_mrr: 7590, trials_ended: 5, trials_converted: 2 }],
      [{ refunds: -7990 }],
      [{ plan: 'MONTHLY', subscribers: 2, mrr: 16080 }],
      [{ method: 'CARD', subscribers: 2 }],
      [{ reason: 'PRECO', total: 1, last_90: 1 }],
      [{ month: '2026-12', subscriptions: 2, amount: 15580 }],
      [{ month: '2026-11', entered: 10, converted: 2, active_now: 2 }],
      [
        {
          id: SUB,
          user_id: USER,
          name: 'Ana Lima',
          plan: 'QUARTERLY',
          price_cents: 22770,
          due_at: new Date('2026-11-18T12:00:00Z'),
          payment_attempt: 2,
          payment_method: 'PIX',
        },
      ],
      [],
      [],
      [],
      [
        {
          id: PAY,
          occurred_at: new Date('2026-11-12T12:00:00Z'),
          status: 'FAILED',
          amount_cents: 0,
          net_amount_cents: 0,
          plan: 'QUARTERLY',
          payment_method: 'CARD',
          price_cents: 22770,
          user_id: USER,
          name: 'Ana Lima',
        },
      ],
    ]);

    const response = await service.revenue();
    expect(() => revenueDashboardResponseSchema.parse(response)).not.toThrow();
    const { data } = response;

    expect(data.currentMonth).toBe('2026-11');
    expect(data.totals).toMatchObject({
      mrrCents: 16080,
      payingSubscribers: 2,
      pastDueSubscribers: 1,
      receivedThisMonthCents: 15580,
      receivedNetThisMonthCents: 14780,
      receivedLastMonthCents: 7990,
      refundsThisMonthCents: -7990,
      canceledThisMonth: 1,
      churnRatePercent: 50,
      trialsEndedLast90d: 5,
      trialsConvertedLast90d: 2,
    });
    expect(data.movement).toEqual({
      startMrrCents: 14780,
      newMrrCents: 7590,
      newCount: 1,
      churnedMrrCents: 6790,
      churnedCount: 1,
      adjustmentsCents: 500,
      endMrrCents: 16080,
    });
    expect(data.monthly.at(-1)).toMatchObject({ receivedCents: 15580, payingSubscribers: 2 });
    expect(data.attention.pastDue[0]).toMatchObject({
      name: 'Ana Lima',
      userId: USER,
      attempts: 2,
    });
    expect(data.recentPayments[0]).toMatchObject({ amountCents: 22770, feeCents: 0 });
  });

  it('sem pagantes no início do mês, a taxa de cancelamento é nula (não zero)', async () => {
    const { service } = setup([
      [
        {
          month: '2026-11',
          mrr: 0,
          paying: 0,
          new_count: 0,
          new_mrr: 0,
          canceled: 0,
          churned_mrr: 0,
        },
      ],
    ]);
    const { data } = await service.revenue();
    expect(data.totals.churnRatePercent).toBeNull();
    expect(data.totals.averageChurnPercent).toBeNull();
    expect(data.recentPayments).toEqual([]);
  });
});

describe('FinanceDashboardService.result', () => {
  it('soma despesas, anúncios e taxas como custos e calcula o resultado do mês', async () => {
    const { service } = setup([
      [
        { month: '2026-10', gross: 20000, net: 19000 },
        { month: '2026-11', gross: 30000, net: 28500 },
      ],
      [
        { month: '2026-10', category: 'INFRA', amount: 5000 },
        { month: '2026-11', category: 'INFRA', amount: 6000 },
        { month: '2026-11', category: 'JURIDICO_CONTABIL', amount: 4000 },
      ],
      [{ month: '2026-11', amount: 2000 }],
      [{ paying: 4, mrr: 32000 }],
      [
        { model: 'gpt-4.1-mini', jobs: 100, priced: 100, unpriced: 0, cost: 12.5 },
        { model: 'sem-preco', jobs: 3, priced: 0, unpriced: 3, cost: 0 },
      ],
      [
        {
          id: EXP,
          occurred_on: '2026-11-05',
          category: 'INFRA',
          supplier: 'Hostinger',
          description: 'VPS',
          amount_cents: 6000,
          is_recurring: true,
          recurrence_period: 'MONTHLY',
          receipt_ref: null,
          reverses_expense_id: null,
          recurring_parent_id: null,
          created_at: new Date('2026-11-05T10:00:00Z'),
          reversed: false,
        },
      ],
    ]);

    const response = await service.result();
    expect(() => resultDashboardResponseSchema.parse(response)).not.toThrow();
    const { data } = response;

    expect(data.monthly).toHaveLength(12);
    expect(data.monthly.at(-1)).toEqual({
      month: '2026-11',
      revenueCents: 30000,
      expensesCents: 10000,
      adSpendCents: 2000,
      paymentFeesCents: 1500,
      costCents: 13500,
      resultCents: 16500,
    });
    expect(data.costByCategoryMonth).toEqual([
      { category: 'INFRA', amountCents: 6000 },
      { category: 'JURIDICO_CONTABIL', amountCents: 4000 },
      { category: 'MARKETING', amountCents: 2000 },
      { category: 'GATEWAY_PAGAMENTO', amountCents: 1500 },
    ]);
    expect(data.costByCategoryYear.find((row) => row.category === 'INFRA')?.amountCents).toBe(
      11000,
    );
    expect(data.perSubscriber).toEqual({
      payingSubscribers: 4,
      revenueCents: 8000,
      costCents: 3375,
      aiCostCents: 313,
    });
    expect(data.ai).toMatchObject({ costCents: 1250, unpricedJobs: 3 });
    expect(data.ai.byModel[1]).toEqual({ model: 'sem-preco', jobs: 3, costCents: null });
    expect(data.expenses[0]).toMatchObject({
      supplier: 'Hostinger',
      reversed: false,
      generated: false,
    });
    expect(data.projection.status).toBe('AVAILABLE');
    expect(data.projection.basisMonths).toEqual(['2026-10']);
  });

  it('sem nenhum movimento, a projeção fica indisponível e a conta por assinante é nula', async () => {
    const { service } = setup([[], [], [], [{ paying: 0, mrr: 0 }], [], []]);
    const { data } = await service.result();
    expect(data.projection.status).toBe('UNAVAILABLE');
    expect(data.perSubscriber).toEqual({
      payingSubscribers: 0,
      revenueCents: null,
      costCents: null,
      aiCostCents: null,
    });
    expect(data.ai.costCents).toBe(0);
  });
});
