import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { webAnalyticsResponse } from '../../../test/control-center-fixtures';

const { getCampaigns, getWebAnalytics } = vi.hoisted(() => ({
  getCampaigns: vi.fn(),
  getWebAnalytics: vi.fn(),
}));
vi.mock('@/lib/marketing-api', () => ({
  getAdSpendLedger: vi.fn().mockResolvedValue({
    data: {
      adSpend: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          channel: 'meta_ads',
          campaign: 'lancamento_agosto',
          spentOn: '2026-08-01',
          amountCents: 129000,
          reversesAdSpendId: null,
          createdAt: '2026-08-01T12:00:00.000Z',
        },
      ],
    },
  }),
  createAdSpend: vi.fn(),
  reverseAdSpend: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getCampaigns,
  getWebAnalytics,
}));

import { CampaignsDashboard } from './campaigns-dashboard';

const metric = (value: number, unit: 'BRL' | 'RATIO' | 'MONTHS') => ({
  value,
  unit,
  status: 'AVAILABLE' as const,
  definition: 'formula conferida',
});

beforeEach(() => {
  getWebAnalytics.mockReset().mockResolvedValue(webAnalyticsResponse);
  getCampaigns.mockReset().mockResolvedValue({
    data: {
      campaigns: [
        {
          campaign: 'lancamento_agosto',
          channel: 'meta_ads',
          students: 12,
          converted: 3,
          investmentBrl: 1200,
          investmentStatus: 'INVESTED',
          cac: metric(400, 'BRL'),
          receivedRevenue: metric(2400, 'BRL'),
          roas: metric(2, 'RATIO'),
          ltv: metric(800, 'BRL'),
          ltvToCac: metric(2, 'RATIO'),
          paybackMonths: metric(1, 'MONTHS'),
          signal: 'ATTENTION',
        },
      ],
      suppressedCampaigns: 1,
      creatives: [
        { content: 'video_depoimento', campaign: 'lancamento_agosto', students: 11, converted: 2 },
      ],
      suppressedCreatives: 2,
      monthlySpend: [{ month: '2026-08', channel: 'meta_ads', amountBrl: 1290 }],
      minimumSegmentSize: 10,
      attributionWindowDays: 60,
      matureCohorts: 1,
      mediaInvestmentBrl: 1290,
    },
    meta: {
      generatedAt: '2026-08-14T12:00:00.000Z',
      timezone: 'America/Sao_Paulo',
      dataQuality: [],
    },
  });
});

describe('CampaignsDashboard', () => {
  it('cruza visitantes do PostHog com a economia do banco e declara supressão e baixa confiança', async () => {
    render(<CampaignsDashboard />);
    const table = await screen.findByRole('region', { name: 'Campanhas, área rolável' });
    const row = within(table).getByRole('row', { name: /lancamento_agosto/ });
    expect(row).toHaveTextContent('180');
    expect(row).toHaveTextContent('R$ 400,00');
    const webOnly = within(table).getByRole('row', { name: /so_no_posthog/ });
    expect(webOnly).toHaveTextContent(/Menos de 10 cadastros atribuídos/);
    expect(
      screen.getByText(/1 campanha\(s\) com menos de 10 cadastros ficam ocultas/),
    ).toBeVisible();
    expect(screen.getByText(/Baixa confiança no LTV/)).toBeVisible();
  });

  it('ensina o fluxo, gera o link da campanha e lista os investimentos lançados', async () => {
    render(<CampaignsDashboard canWrite />);
    expect(await screen.findByRole('region', { name: 'Como usar esta tela' })).toBeVisible();
    const builder = screen.getByRole('region', { name: 'Gerador de link de campanha' });
    await userEvent.type(within(builder).getByLabelText('Nome da campanha'), 'Black Friday 2026');
    expect(
      within(builder).getByText(
        /utm_source=instagram&utm_medium=paid_social&utm_campaign=black_friday_2026/,
      ),
    ).toBeVisible();
    const ledger = screen.getByRole('region', { name: 'Investimentos lançados' });
    expect(await within(ledger).findByText('lancamento_agosto')).toBeVisible();
    expect(within(ledger).getByRole('button', { name: /Lançar investimento/ })).toBeVisible();
    expect(within(ledger).getByRole('button', { name: /Estornar/ })).toBeVisible();

    await userEvent.click(within(ledger).getByRole('button', { name: /Lançar investimento/ }));
    const dialog = screen.getByRole('dialog');
    const spentOn = within(dialog).getByLabelText('Data do gasto');
    await userEvent.clear(spentOn);
    await userEvent.type(spentOn, '03/12/2026');
    expect(spentOn).toHaveValue('03/12/2026');
  });

  it('sem permissão de escrita não oferece lançar nem estornar', async () => {
    render(<CampaignsDashboard />);
    const ledger = await screen.findByRole('region', { name: 'Investimentos lançados' });
    await within(ledger).findByText('lancamento_agosto');
    expect(within(ledger).queryByRole('button', { name: /Lançar investimento/ })).toBeNull();
    expect(within(ledger).queryByRole('button', { name: /Estornar/ })).toBeNull();
  });

  it('mostra criativos, investimento por mês e experimentos', async () => {
    render(<CampaignsDashboard />);
    expect(await screen.findByText('video_depoimento · lancamento_agosto')).toBeVisible();
    expect(screen.getByText(/2 criativo\(s\) com menos de 10/)).toBeVisible();
    const experiments = await screen.findByRole('region', { name: 'Experimentos' });
    expect(within(experiments).getByText('Preço anual em destaque')).toBeVisible();
    expect(within(experiments).getByText('Rodando')).toBeVisible();
  });
});
