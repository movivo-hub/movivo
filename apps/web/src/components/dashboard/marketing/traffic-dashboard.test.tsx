import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { webAnalyticsResponse } from '../../../../test/control-center-fixtures';

const { getWebAnalytics } = vi.hoisted(() => ({ getWebAnalytics: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getWebAnalytics,
}));

import { TrafficDashboard } from './traffic-dashboard';

beforeEach(() => getWebAnalytics.mockReset().mockResolvedValue(webAnalyticsResponse));

describe('TrafficDashboard', () => {
  it('mostra os KPIs do PostHog com variação e troca a série do gráfico', async () => {
    render(<TrafficDashboard />);
    expect(await screen.findByRole('heading', { name: 'Tráfego do site' })).toBeVisible();
    const kpis = screen.getByRole('region', { name: 'Indicadores do período' });
    const visitors = within(kpis).getByRole('button', { name: /Visitantes/ });
    expect(visitors).toHaveAttribute('aria-pressed', 'true');
    expect(visitors).toHaveTextContent('1.200');
    expect(visitors).toHaveTextContent('20%');
    expect(within(kpis).getByText('40%')).toBeVisible();
    expect(within(kpis).getByText('5 p.p.')).toBeVisible();
    await userEvent.click(within(kpis).getByRole('button', { name: /Visualizações de página/ }));
    expect(within(kpis).getByRole('button', { name: /Visualizações de página/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
  });

  it('traduz origem e dispositivo e alterna abas sem nova chamada', async () => {
    render(<TrafficDashboard />);
    const origin = await screen.findByRole('region', { name: 'Origem do tráfego' });
    expect(within(origin).getByText('Acesso direto')).toBeVisible();
    expect(within(origin).getByText('instagram.com')).toBeVisible();
    await userEvent.click(within(origin).getByRole('tab', { name: 'Fonte do link' }));
    expect(within(origin).getByText('instagram')).toBeVisible();
    const tech = screen.getByRole('region', { name: 'Tecnologia' });
    expect(within(tech).getByText('Celular')).toBeVisible();
    expect(getWebAnalytics).toHaveBeenCalledTimes(1);
  });

  it('mostra o engajamento da landing com a pergunta do FAQ por extenso', async () => {
    render(<TrafficDashboard />);
    const reading = await screen.findByRole('region', { name: 'Até onde a pessoa lê' });
    expect(within(reading).getByText('Preços')).toBeVisible();
    expect(within(reading).getByText('42%')).toBeVisible();
    const faq = screen.getByRole('region', { name: 'Dúvidas abertas no FAQ' });
    expect(within(faq).getByText('A MOVIVO é um aplicativo?')).toBeVisible();
  });

  it('troca de período e "Atualizar" pede leitura nova uma única vez', async () => {
    render(<TrafficDashboard />);
    await screen.findByRole('heading', { name: 'Tráfego do site' });
    await userEvent.click(screen.getByRole('radio', { name: '90 dias' }));
    expect(getWebAnalytics).toHaveBeenLastCalledWith(
      90,
      expect.objectContaining({ refresh: false }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Atualizar/ }));
    expect(getWebAnalytics).toHaveBeenLastCalledWith(
      90,
      expect.objectContaining({ refresh: true }),
    );
  });

  it('sem configuração explica o que falta, sem quebrar a tela', async () => {
    getWebAnalytics.mockResolvedValue({
      ...webAnalyticsResponse,
      data: {
        ...webAnalyticsResponse.data,
        status: 'NOT_CONFIGURED',
        reason: 'Falta configurar a leitura do PostHog na API.',
        kpis: null,
        breakdowns: null,
        landing: null,
        experiments: null,
        daily: [],
      },
    });
    render(<TrafficDashboard />);
    expect(await screen.findByText('PostHog ainda não está ligado ao painel')).toBeVisible();
    expect(screen.getByText(/chave pessoal e o número do projeto/)).toBeVisible();
    expect(
      screen.queryByRole('region', { name: 'Indicadores do período' }),
    ).not.toBeInTheDocument();
  });
});
