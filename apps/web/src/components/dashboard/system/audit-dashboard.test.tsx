import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getAuditEvents } = vi.hoisted(() => ({ getAuditEvents: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getAuditEvents,
}));
const { getAuditOverview } = vi.hoisted(() => ({ getAuditOverview: vi.fn() }));
vi.mock('@/lib/system-api', () => ({ getAuditOverview }));

import { AuditDashboard } from './audit-dashboard';

const actorId = '11111111-1111-4111-8111-111111111111';
const response = {
  data: {
    events: [
      {
        id: 7,
        actorId,
        actorName: 'Rodrigo',
        subjectId: '22222222-2222-4222-8222-222222222222',
        action: 'AI_CONFIG_PUBLISHED',
        entityType: 'agent_config',
        entityId: '33333333-3333-4333-8333-333333333333',
        createdAt: '2026-08-14T02:00:00.000Z',
      },
    ],
    actors: [{ id: actorId, name: 'Rodrigo' }],
    actions: ['AI_CONFIG_PUBLISHED'],
    pagination: { page: 1, pageSize: 25, total: 1, totalPages: 1 },
  },
  meta: {
    generatedAt: '2026-08-14T02:01:00.000Z',
    timezone: 'America/Sao_Paulo' as const,
    dataQuality: [],
  },
};

function overview(integrity = { checked: 500, invalidHash: 0, orphans: 0, forks: 1 }) {
  return {
    data: {
      total: 500,
      last24h: 12,
      last7d: 80,
      actors7d: 3,
      authFailures24h: 2,
      topActions: [{ action: 'HEALTH_DATA_VIEWED', total: 40 }],
      daily: [
        { day: '2026-11-29', total: 30 },
        { day: '2026-11-30', total: 12 },
      ],
      integrity,
    },
    meta: response.meta,
  };
}

beforeEach(() => {
  getAuditEvents.mockReset().mockResolvedValue(response);
  getAuditOverview.mockReset().mockResolvedValue(overview());
});

describe('AuditDashboard', () => {
  it('resume a trilha, traduz as ações e mostra a integridade', async () => {
    render(<AuditDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Resumo da auditoria' });
    expect(kpis).toHaveTextContent(/Eventos em 24 h\s*12/);
    expect(kpis).toHaveTextContent(/Falhas de acesso \(24 h\)\s*2/);
    expect(screen.getByText('Leu dados de saúde de um aluno')).toBeVisible();
    expect(screen.getByText('Nenhum registro alterado ou apagado')).toBeVisible();
  });

  it('alerta quando a cadeia de hashes não fecha', async () => {
    getAuditOverview.mockResolvedValue(
      overview({ checked: 500, invalidHash: 1, orphans: 0, forks: 0 }),
    );
    render(<AuditDashboard />);
    expect(
      await screen.findByText('A verificação da trilha encontrou inconsistências'),
    ).toBeVisible();
    expect(screen.getByText('Inconsistência encontrada')).toBeVisible();
  });

  it('lista eventos sem expor identificadores completos', async () => {
    render(<AuditDashboard />);
    expect((await screen.findAllByText('Ai config published')).length).toBeGreaterThan(0);
    expect(screen.getAllByText('Rodrigo').length).toBeGreaterThan(0);
    expect(screen.queryByText('33333333-3333-4333-8333-333333333333')).toBeNull();
  });

  it('busca por ator, ação e período', async () => {
    const user = userEvent.setup();
    render(<AuditDashboard />);
    await screen.findAllByText('Ai config published');
    await user.selectOptions(screen.getByLabelText('Pessoa'), actorId);
    await user.selectOptions(screen.getByLabelText('Ação'), 'AI_CONFIG_PUBLISHED');
    await user.type(screen.getByLabelText('De'), '01/08/2026');
    await user.type(screen.getByLabelText('Até'), '14/08/2026');
    await user.click(screen.getByRole('button', { name: 'Buscar' }));
    await waitFor(() =>
      expect(getAuditEvents).toHaveBeenLastCalledWith(
        {
          actorId,
          action: 'AI_CONFIG_PUBLISHED',
          from: '2026-08-01',
          to: '2026-08-14',
          page: 1,
          pageSize: 25,
        },
        expect.any(AbortSignal),
      ),
    );
  });
});
