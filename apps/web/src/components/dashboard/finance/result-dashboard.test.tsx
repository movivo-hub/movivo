import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ResultDashboardResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getResultDashboard } = vi.hoisted(() => ({ getResultDashboard: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getResultDashboard,
}));
const finance = vi.hoisted(() => ({ createExpense: vi.fn(), reverseExpense: vi.fn() }));
vi.mock('@/lib/finance-api', () => finance);

import { ResultDashboard } from './result-dashboard';

const EXPENSE = '44444444-4444-4444-8444-444444444444';

function month(value: string, revenue: number, cost: number) {
  return {
    month: value,
    revenueCents: revenue,
    costCents: cost,
    expensesCents: cost,
    adSpendCents: 0,
    paymentFeesCents: 0,
    resultCents: revenue - cost,
  };
}

const response: ResultDashboardResponse = {
  data: {
    currentMonth: '2026-11',
    monthly: [
      ...Array.from({ length: 9 }, (_, index) =>
        month(`2026-${String(index + 1).padStart(2, '0')}`, 0, 0),
      ),
      month('2026-10', 20000, 25000),
      month('2026-11', 30000, 13500),
    ],
    costByCategoryMonth: [
      { category: 'INFRA', amountCents: 6000 },
      { category: 'GATEWAY_PAGAMENTO', amountCents: 1500 },
    ],
    costByCategoryYear: [{ category: 'INFRA', amountCents: 11000 }],
    perSubscriber: { payingSubscribers: 4, revenueCents: 8000, costCents: 3375, aiCostCents: 313 },
    ai: { windowDays: 30, costCents: 1250, unpricedJobs: 0, byModel: [] },
    expenses: [
      {
        id: EXPENSE,
        occurredOn: '2026-11-05',
        category: 'INFRA',
        supplier: 'Hostinger',
        description: 'Servidor VPS',
        amountCents: 6000,
        isRecurring: true,
        recurrencePeriod: 'MONTHLY',
        receiptRef: null,
        reversesExpenseId: null,
        reversed: false,
        generated: false,
        createdAt: '2026-11-05T10:00:00.000Z',
      },
    ],
    projection: {
      status: 'AVAILABLE',
      basisMonths: ['2026-10'],
      horizonMonths: 3,
      method: 'média',
      reason: null,
      scenarios: (['CONSERVATIVE', 'BASE', 'OPTIMISTIC'] as const).map((scenario) => ({
        scenario,
        revenueFactor: 1,
        costFactor: 1,
        totalRevenueBrl: 600,
        totalCostBrl: 750,
        totalResultBrl: -150,
        months: ['2026-12', '2027-01', '2027-02'].map((item) => ({
          month: item,
          projectedRevenueBrl: 200,
          projectedCostBrl: 250,
          projectedResultBrl: -50,
        })),
      })),
    },
  },
  meta: { generatedAt: '2026-11-29T12:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  getResultDashboard.mockReset();
  getResultDashboard.mockResolvedValue(response);
  finance.createExpense.mockReset();
  finance.reverseExpense.mockReset();
  finance.createExpense.mockResolvedValue({});
  finance.reverseExpense.mockResolvedValue({});
});

describe('ResultDashboard', () => {
  it('mostra recebido, custos, resultado e margem do mês em linguagem simples', async () => {
    render(<ResultDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Resultado do mês' });
    expect(within(kpis).getByRole('button', { name: /Resultado em novembro/ })).toHaveTextContent(
      'Sobrou dinheiro no mês (lucro)',
    );
    expect(within(kpis).getByRole('button', { name: /Margem/ })).toHaveTextContent(
      'sobram R$ 55,00',
    );
    const where = screen.getByRole('region', { name: 'Para onde vai o dinheiro' });
    expect(within(where).getByText('Taxas de pagamento')).toBeVisible();
  });

  it('a tabela mês a mês começa no primeiro mês com movimento', async () => {
    render(<ResultDashboard />);
    const table = await screen.findByRole('table', { name: 'Resultado mês a mês' });
    const rows = within(table).getAllByRole('row');
    expect(rows).toHaveLength(3);
    expect(within(table).getByText('− R$ 50,00')).toBeVisible();
  });

  it('projeção em três cenários com nomes que se entendem', async () => {
    render(<ResultDashboard />);
    const panel = await screen.findByRole('region', { name: 'Próximos 3 meses' });
    expect(within(panel).getByRole('heading', { name: 'Se piorar' })).toBeVisible();
    expect(within(panel).getByRole('heading', { name: 'Se seguir igual' })).toBeVisible();
    expect(within(panel).getByRole('heading', { name: 'Se melhorar' })).toBeVisible();
  });

  it('lança despesa em centavos, com recorrência', async () => {
    render(<ResultDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nova despesa' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Valor (R$)'), '249,90');
    const occurredOn = within(dialog).getByLabelText('Data da despesa');
    await userEvent.clear(occurredOn);
    await userEvent.type(occurredOn, '05/12/2026');
    await userEvent.selectOptions(within(dialog).getByLabelText('Repete?'), 'MONTHLY');
    await userEvent.type(within(dialog).getByLabelText('Pago a'), 'Contabilizei');
    await userEvent.type(within(dialog).getByLabelText('O que foi pago'), 'Contador de novembro');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lançar despesa' }));
    await waitFor(() =>
      expect(finance.createExpense).toHaveBeenCalledWith(
        expect.objectContaining({
          amountCents: 24990,
          occurredOn: '2026-12-05',
          category: 'INFRA',
          supplier: 'Contabilizei',
          description: 'Contador de novembro',
          isRecurring: true,
          recurrencePeriod: 'MONTHLY',
          receiptRef: null,
        }),
      ),
    );
    expect(getResultDashboard).toHaveBeenCalledTimes(2);
  });

  it('não envia despesa sem valor', async () => {
    render(<ResultDashboard canWrite />);
    await userEvent.click(await screen.findByRole('button', { name: 'Nova despesa' }));
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Lançar despesa' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Informe um valor maior que zero.');
    expect(finance.createExpense).not.toHaveBeenCalled();
  });

  it('estorna com motivo', async () => {
    render(<ResultDashboard canWrite />);
    await userEvent.click(
      await screen.findByRole('button', { name: /Estornar despesa Hostinger de R\$\s60,00/ }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.type(within(dialog).getByLabelText('Motivo do estorno'), 'Valor errado');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Estornar' }));
    await waitFor(() =>
      expect(finance.reverseExpense).toHaveBeenCalledWith(EXPENSE, 'Valor errado'),
    );
  });

  it('só leitura: sem botões de lançar ou estornar', async () => {
    render(<ResultDashboard />);
    await screen.findByRole('region', { name: 'Despesas lançadas' });
    expect(screen.queryByRole('button', { name: 'Nova despesa' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Estornar despesa/ })).toBeNull();
  });
});
