import { render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import {
  marketingInsightsResponse,
  marketingResponse,
  webAnalyticsResponse,
} from '../../../../test/control-center-fixtures';

const { getCancellations, getMarketing, getMarketingInsights, getWebAnalytics } = vi.hoisted(
  () => ({
    getCancellations: vi.fn(),
    getMarketing: vi.fn(),
    getMarketingInsights: vi.fn(),
    getWebAnalytics: vi.fn(),
  }),
);
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getCancellations,
  getMarketing,
  getMarketingInsights,
  getWebAnalytics,
}));

import { AudienceDashboard } from './audience-dashboard';

const USER = '77777777-7777-4777-8777-777777777777';

const cancellationsResponse = {
  data: {
    periodDays: 30,
    cancellations: 8,
    answered: 4,
    contactOk: 1,
    reasons: [
      { reason: 'PRICE', label: 'Está caro para mim agora', count: 3 },
      { reason: 'NO_TIME', label: 'Estou sem tempo para treinar', count: 1 },
    ],
    contacts: [
      {
        userId: USER,
        name: 'Bruna Lima',
        reason: 'PRICE',
        label: 'Está caro para mim agora',
        details: 'Volto se tiver desconto',
        plan: 'MONTHLY',
        canceledAt: '2026-12-01T15:00:00.000Z',
      },
    ],
  },
  meta: { generatedAt: '2026-12-04T12:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  getCancellations.mockReset().mockResolvedValue(cancellationsResponse);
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

  it('mostra os motivos de cancelamento e a lista de quem aceita ser chamado', async () => {
    render(<AudienceDashboard canOpenStudent />);
    const reasons = await screen.findByRole('region', { name: 'Por que as pessoas cancelam' });
    expect(await within(reasons).findByText('Está caro para mim agora')).toBeVisible();
    expect(within(reasons).getByText('75%')).toBeVisible();
    expect(within(reasons).getByText('50% dos cancelamentos')).toBeVisible();
    const list = screen.getByRole('region', { name: 'Lista de reconquista' });
    expect(await within(list).findByRole('link', { name: 'Bruna Lima' })).toHaveAttribute(
      'href',
      `/dashboard/alunos/${USER}`,
    );
    expect(within(list).getByText('Volto se tiver desconto')).toBeVisible();
  });
});
