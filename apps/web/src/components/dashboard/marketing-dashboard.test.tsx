import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import {
  marketingInsightsResponse,
  marketingResponse,
  webAnalyticsResponse,
} from '../../../test/control-center-fixtures';

const { getMarketing, getMarketingInsights, getWebAnalytics } = vi.hoisted(() => ({
  getMarketing: vi.fn(),
  getMarketingInsights: vi.fn(),
  getWebAnalytics: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getMarketing,
  getMarketingInsights,
  getWebAnalytics,
}));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { MarketingDashboard } from './marketing-dashboard';

beforeEach(() => {
  getMarketing.mockReset().mockResolvedValue(marketingResponse);
  getMarketingInsights.mockReset().mockResolvedValue(marketingInsightsResponse);
  getWebAnalytics.mockReset().mockResolvedValue(webAnalyticsResponse);
});

describe('MarketingDashboard (Aquisição & Canais)', () => {
  it('fecha o funil completo juntando PostHog e banco, com a origem de cada etapa', async () => {
    render(<MarketingDashboard />);
    const funnel = await screen.findByRole('region', { name: 'Funil completo do período' });
    const steps = await within(funnel).findAllByRole('listitem');
    expect(steps).toHaveLength(6);
    expect(steps[0]).toHaveTextContent('Visitaram o site');
    expect(steps[0]).toHaveTextContent('1.200');
    expect(steps[0]).toHaveTextContent('PostHog');
    expect(steps[2]).toHaveTextContent('Iniciaram o cadastro');
    expect(steps[2]).toHaveTextContent('Banco MOVIVO');
    expect(steps[5]).toHaveTextContent('Pagaram a assinatura');
    expect(steps[5]).toHaveTextContent('6');
    expect(steps[5]).not.toHaveTextContent('menos de 10');
  });

  it('enquanto o período carrega, as etapas do banco dizem carregando', async () => {
    getMarketingInsights.mockReturnValue(new Promise(() => undefined));
    render(<MarketingDashboard />);
    const funnel = await screen.findByRole('region', { name: 'Funil completo do período' });
    const steps = within(funnel).getAllByRole('listitem');
    for (const step of steps.slice(2)) expect(step).toHaveTextContent('carregando');
  });

  it('pede os dois blocos de período ao trocar a janela', async () => {
    render(<MarketingDashboard />);
    await screen.findByRole('region', { name: 'Funil completo do período' });
    await userEvent.click(screen.getByRole('radio', { name: '7 dias' }));
    expect(getMarketingInsights).toHaveBeenLastCalledWith(7, expect.anything());
    expect(getWebAnalytics).toHaveBeenLastCalledWith(7, expect.anything());
  });

  it('mostra variação contra o período anterior nos KPIs', async () => {
    render(<MarketingDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Indicadores do período' });
    expect(within(kpis).getByText('25%')).toBeVisible();
    expect(within(kpis).getByText('Assinaturas pagas').closest('div')).toBeTruthy();
  });

  it('sem PostHog configurado, o topo do funil diz por quê e o resto continua', async () => {
    getWebAnalytics.mockResolvedValue({
      ...webAnalyticsResponse,
      data: {
        ...webAnalyticsResponse.data,
        status: 'NOT_CONFIGURED',
        reason: 'Falta configurar.',
        kpis: null,
        breakdowns: null,
        landing: null,
        experiments: null,
      },
    });
    render(<MarketingDashboard />);
    expect(await screen.findByText('PostHog ainda não está ligado ao painel')).toBeVisible();
    const funnel = screen.getByRole('region', { name: 'Funil completo do período' });
    expect(within(funnel).getAllByText('PostHog não configurado')).toHaveLength(2);
    expect(await within(funnel).findByText('250')).toBeVisible();
  });

  it('lista o abandono por etapa e nomeia o ponto de parada', async () => {
    render(<MarketingDashboard />);
    const panel = await screen.findByRole('region', { name: 'Onde o cadastro se perde' });
    expect(within(panel).getByText(/Etapa 1 — cadastro · maior queda/)).toBeVisible();
    expect(within(panel).getByText('38,7%')).toBeVisible();
    expect(
      within(panel).getByText(/Código de verificação do WhatsApp \(74 sessões\)/),
    ).toBeVisible();
  });

  it('suprime o funil inteiro quando o backend não publica etapas', async () => {
    getMarketing.mockResolvedValue({
      ...marketingResponse,
      data: {
        ...marketingResponse.data,
        anamnesisFunnel: {
          settledSessions: 0,
          steps: [],
          worstStep: null,
          exitPoint: {
            status: 'UNAVAILABLE' as const,
            step: null,
            checkpoint: null,
            count: null,
            reason: 'Amostra insuficiente: alguma etapa ficaria com menos de 10 sessões.',
          },
        },
      },
    });
    render(<MarketingDashboard />);
    expect(
      await screen.findByRole('heading', { name: 'Funil suprimido por privacidade' }),
    ).toBeVisible();
    expect(screen.queryByText(/maior queda/)).not.toBeInTheDocument();
  });

  it('exibe CAC/ROAS por canal e nunca R$ 0,00 em canal sem investimento (US-8.6)', async () => {
    render(<MarketingDashboard />);
    const panel = await screen.findByRole('region', { name: 'Desempenho por canal' });
    expect(within(panel).getByText(/convertidos em até 60 dias após o cadastro/i)).toBeVisible();
    expect(within(panel).getByText('R$ 100,00')).toBeVisible();
    expect(within(panel).getByText('sem investimento direto')).toBeVisible();
    expect(within(panel).queryByText('R$ 0,00')).not.toBeInTheDocument();
    expect(within(panel).getByText(/baixa confiança/i)).toBeVisible();
  });

  it('renderiza a sazonalidade de cadastro, não de mensagens', async () => {
    render(<MarketingDashboard />);
    expect(
      await screen.findByRole('heading', { name: 'Quando as pessoas começam o cadastro' }),
    ).toBeVisible();
  });

  it('em 403 não oferece nova tentativa', async () => {
    getMarketing.mockRejectedValueOnce(new ControlCenterApiError(403, 'Sem acesso a Analytics.'));
    render(<MarketingDashboard />);
    expect(
      await screen.findByRole('heading', { name: 'Este setor não faz parte do seu acesso' }),
    ).toBeVisible();
    expect(screen.queryByRole('button', { name: /tentar novamente/i })).not.toBeInTheDocument();
  });

  it('permite recarregar após falha de rede', async () => {
    getMarketing
      .mockRejectedValueOnce(new ControlCenterApiError(502, 'Contrato inválido.'))
      .mockResolvedValueOnce(marketingResponse);
    render(<MarketingDashboard />);
    await userEvent.click(await screen.findByRole('button', { name: /tentar novamente/i }));
    expect(await screen.findByRole('region', { name: 'Funil completo do período' })).toBeVisible();
  });
});
