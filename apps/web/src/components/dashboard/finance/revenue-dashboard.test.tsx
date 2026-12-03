import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { RevenueDashboardResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getRevenueDashboard } = vi.hoisted(() => ({ getRevenueDashboard: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getRevenueDashboard,
}));

import { RevenueDashboard } from './revenue-dashboard';

const USER = '11111111-1111-4111-8111-111111111111';
const SUB = '22222222-2222-4222-8222-222222222222';

function month(value: string, mrr: number, paying: number, received = 0) {
  return {
    month: value,
    mrrCents: mrr,
    payingSubscribers: paying,
    newSubscribers: 0,
    canceled: 0,
    receivedCents: received,
    receivedNetCents: received,
  };
}

const response: RevenueDashboardResponse = {
  data: {
    currentMonth: '2026-11',
    totals: {
      mrrCents: 16080,
      payingSubscribers: 2,
      pastDueSubscribers: 1,
      pastDueMrrCents: 7590,
      trialing: 4,
      receivedThisMonthCents: 15580,
      receivedNetThisMonthCents: 14780,
      receivedLastMonthCents: 7990,
      refundsThisMonthCents: 0,
      canceledThisMonth: 1,
      churnRatePercent: 50,
      averageChurnPercent: 10,
      trialsEndedLast90d: 5,
      trialsConvertedLast90d: 2,
    },
    monthly: [
      month('2026-09', 7990, 1),
      month('2026-10', 14780, 2, 7990),
      month('2026-11', 16080, 2, 15580),
    ],
    movement: {
      startMrrCents: 14780,
      newMrrCents: 7590,
      newCount: 1,
      churnedMrrCents: 6790,
      churnedCount: 1,
      adjustmentsCents: 500,
      endMrrCents: 16080,
    },
    byPlan: [{ plan: 'MONTHLY', subscribers: 2, mrrCents: 16080 }],
    byPaymentMethod: [{ method: 'PIX_AUTOMATIC', subscribers: 2 }],
    cancelReasons: [{ reason: 'ARREPENDIMENTO', total: 1, last90Days: 1 }],
    renewals: [{ month: '2026-12', subscriptions: 2, amountCents: 15580 }],
    cohorts: [{ month: '2026-11', entered: 10, converted: 2, activeNow: 2 }],
    attention: {
      pastDue: [
        {
          subscriptionId: SUB,
          userId: USER,
          name: 'Ana Lima',
          plan: 'QUARTERLY',
          amountCents: 22770,
          dueAt: '2026-11-18T12:00:00.000Z',
          attempts: 2,
          method: 'PIX',
        },
      ],
      trialsEnding: [
        {
          subscriptionId: SUB,
          userId: USER,
          name: 'Bruno Reis',
          plan: 'MONTHLY',
          endsAt: '2026-12-02T12:00:00.000Z',
          lastMessageAt: null,
        },
      ],
      silentRenewals: [],
      orphanPayments: [],
    },
    recentPayments: [
      {
        id: '33333333-3333-4333-8333-333333333333',
        occurredAt: '2026-11-12T12:00:00.000Z',
        userId: USER,
        name: 'Ana Lima',
        plan: 'QUARTERLY',
        method: 'CARD',
        status: 'FAILED',
        amountCents: 22770,
        feeCents: 0,
      },
    ],
  },
  meta: { generatedAt: '2026-11-29T12:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  getRevenueDashboard.mockReset();
  getRevenueDashboard.mockResolvedValue(response);
});

describe('RevenueDashboard', () => {
  it('abre pelos números do mês em linguagem natural', async () => {
    render(<RevenueDashboard canOpenStudent />);
    const kpis = await screen.findByRole('region', { name: 'Receita do mês' });
    expect(
      within(kpis).getByRole('button', { name: /Receita recorrente mensal/ }),
    ).toHaveTextContent('R$ 161');
    expect(within(kpis).getByRole('button', { name: /Assinantes pagantes/ })).toHaveTextContent(
      '1 com pagamento atrasado',
    );
    expect(
      within(kpis).getByRole('button', { name: /Cancelamentos em novembro/ }),
    ).toHaveTextContent('50% dos pagantes do início do mês');
    const health = screen.getByRole('region', { name: 'Saúde da base' });
    expect(health).toHaveTextContent('40%');
    expect(health).toHaveTextContent('Fica em média 10 meses');
  });

  it('explica a variação da receita do mês, inclusive o ajuste', async () => {
    render(<RevenueDashboard />);
    const panel = await screen.findByRole('region', { name: 'O que mudou na receita do mês' });
    expect(panel).toHaveTextContent('+ R$ 75,90');
    expect(panel).toHaveTextContent('− R$ 67,90');
    expect(panel).toHaveTextContent('Ajustes');
    expect(panel).toHaveTextContent('R$ 160,80');
  });

  it('nunca mostra código cru: plano, forma de pagamento, motivo e situação em PT-BR', async () => {
    render(<RevenueDashboard />);
    expect(await screen.findByText('Pix Automático')).toBeVisible();
    expect(screen.getByText('Desistiu nos 7 dias de arrependimento')).toBeVisible();
    expect(screen.getByText('Falhou')).toBeVisible();
    expect(screen.queryByText('PIX_AUTOMATIC')).toBeNull();
    expect(screen.queryByText('ARREPENDIMENTO')).toBeNull();
  });

  it('lista quem precisa de atenção com link para a ficha do aluno', async () => {
    render(<RevenueDashboard canOpenStudent />);
    const table = await screen.findByRole('table', { name: 'Pagamentos atrasados' });
    expect(within(table).getByRole('link', { name: 'Ana Lima' })).toHaveAttribute(
      'href',
      `/dashboard/alunos/${USER}`,
    );
    await userEvent.click(screen.getByRole('tab', { name: 'Teste grátis acabando (1)' }));
    const trials = screen.getByRole('table', { name: 'Testes grátis acabando' });
    expect(within(trials).getByText('Bruno Reis')).toBeVisible();
    expect(within(trials).getByText('nunca')).toBeVisible();
  });

  it('sem acesso a Alunos, mostra o nome sem link', async () => {
    render(<RevenueDashboard />);
    const table = await screen.findByRole('table', { name: 'Pagamentos atrasados' });
    expect(within(table).getByText('Ana Lima')).toBeVisible();
    expect(within(table).queryByRole('link')).toBeNull();
  });
});
