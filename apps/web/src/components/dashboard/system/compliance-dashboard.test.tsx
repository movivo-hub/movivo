import { render, screen, within } from '@testing-library/react';
import type { PrivacyOverviewResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ControlCenterApiError } from '@/lib/control-center-api';

const { getPrivacyOverview } = vi.hoisted(() => ({ getPrivacyOverview: vi.fn() }));
vi.mock('@/lib/system-api', () => ({ getPrivacyOverview }));

import { ComplianceDashboard } from './compliance-dashboard';

function overview(over: Partial<PrivacyOverviewResponse['data']> = {}): PrivacyOverviewResponse {
  return {
    data: {
      consents: [
        { type: 'HEALTH_DATA', active: 30, revoked: 2 },
        { type: 'MARKETING', active: 10, revoked: 0 },
      ],
      healthReads: { last7d: 15, last30d: 118, byActor: [{ name: 'Ana', total: 15 }] },
      bulkViews7d: 9,
      subjects: { total: 42, anonymized: 1 },
      controls: [
        {
          key: 'audit-immutable',
          label: 'Trilha de auditoria imutável',
          ok: true,
          detail: 'Ativos.',
        },
        { key: 'staff-mfa', label: 'Autenticador na equipe', ok: true, detail: 'Todas.' },
      ],
      sensitiveEvents: [
        {
          id: 1,
          action: 'HEALTH_DATA_VIEWED',
          actorName: 'Ana',
          entityType: 'student',
          createdAt: '2026-11-30T12:00:00.000Z',
        },
      ],
      ...over,
    },
    meta: {
      generatedAt: '2026-11-30T15:00:00.000Z',
      timezone: 'America/Sao_Paulo',
      dataQuality: [],
    },
  };
}

beforeEach(() => {
  getPrivacyOverview.mockReset().mockResolvedValue(overview());
});

describe('ComplianceDashboard', () => {
  it('soma consentimentos, mostra leituras de saúde e quem leu', async () => {
    render(<ComplianceDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Resumo de privacidade' });
    expect(kpis).toHaveTextContent(/Consentimentos ativos\s*40/);
    expect(kpis).toHaveTextContent(/2 revogado/);
    expect(kpis).toHaveTextContent(/118 em 30 dias/);
    expect(screen.getByText('Dados de saúde (art. 11)')).toBeVisible();
    const events = screen.getByRole('table', { name: 'Eventos sensíveis' });
    expect(within(events).getByText('Leu dados de saúde de um aluno')).toBeVisible();
  });

  it('avisa quando um controle de proteção falha', async () => {
    getPrivacyOverview.mockResolvedValue(
      overview({
        controls: [
          { key: 'health-cipher', label: 'Cifra dos dados de saúde', ok: false, detail: 'Falha.' },
        ],
      }),
    );
    render(<ComplianceDashboard />);
    expect(await screen.findByText('1 controle(s) de proteção pedem atenção')).toBeVisible();
    expect(screen.getByText('Atenção')).toBeVisible();
  });

  it('em 403 mostra o setor fora do acesso', async () => {
    getPrivacyOverview.mockImplementation(async () => {
      throw new ControlCenterApiError(403, 'Sem acesso.');
    });
    render(<ComplianceDashboard />);
    expect(
      await screen.findByRole('heading', { name: 'Este setor não faz parte do seu acesso' }),
    ).toBeVisible();
  });
});
