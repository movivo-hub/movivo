import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import {
  marketingInsightsResponse,
  marketingResponse,
  webAnalyticsResponse,
} from '../../../../test/control-center-fixtures';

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

import { AudienceDashboard } from './audience-dashboard';

beforeEach(() => {
  getMarketing.mockReset().mockResolvedValue(marketingResponse);
  getMarketingInsights.mockReset().mockResolvedValue(marketingInsightsResponse);
  getWebAnalytics.mockReset().mockResolvedValue(webAnalyticsResponse);
});

describe('AudienceDashboard (Perfil de Clientes)', () => {
  it('publica só segmentos acima do mínimo, com rótulo e participação', async () => {
    render(<AudienceDashboard />);
    const goal = await screen.findByRole('region', { name: 'Objetivo principal' });
    expect(within(goal).getByText('Hipertrofia')).toBeVisible();
    expect(within(goal).getByText('100%')).toBeVisible();
    expect(screen.getByText(/Hoje há 3 segmentos ocultos/)).toBeVisible();
    const modality = screen.getByRole('region', { name: 'Modalidade' });
    expect(within(modality).getByText(/Oculto: algum grupo teria menos de 10/)).toBeVisible();
  });

  it('resume o perfil predominante nos KPIs', async () => {
    render(<AudienceDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Perfil predominante' });
    expect(within(kpis).getByText('188')).toBeVisible();
    expect(within(kpis).getByText('25 a 34 anos')).toBeVisible();
  });

  it('mostra o plano da intenção à contratação e oculta coluna com célula pequena', async () => {
    render(<AudienceDashboard />);
    const plans = await screen.findByRole('region', { name: 'Plano: da intenção à contratação' });
    expect(await within(plans).findByText('Clicado nos preços')).toBeVisible();
    expect(within(plans).getByText('200')).toBeVisible();
    expect(within(plans).getByText(/Oculto: algum plano teria menos de 10/)).toBeVisible();
  });
});
