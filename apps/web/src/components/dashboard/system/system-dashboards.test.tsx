import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { SystemOpsResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { systemResponse } from '../../../../test/control-center-fixtures';

const { getSystemSummary } = vi.hoisted(() => ({ getSystemSummary: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getSystemSummary,
}));
const api = vi.hoisted(() => ({
  getSystemOps: vi.fn(),
  retryFailedJob: vi.fn(),
  removeFailedJob: vi.fn(),
  retryAllFailed: vi.fn(),
  setQueuePaused: vi.fn(),
}));
vi.mock('@/lib/system-api', () => api);

import { HealthDashboard } from './health-dashboard';
import { QueuesDashboard } from './queues-dashboard';

const ops: SystemOpsResponse = {
  data: {
    checkedAt: '2026-11-30T15:00:00.000Z',
    overall: 'DOWN',
    components: [
      {
        key: 'database',
        name: 'Banco de dados (Postgres)',
        group: 'INFRA',
        state: 'OK',
        latencyMs: 10,
        detail: 'Respondendo pelo PgBouncer.',
      },
      {
        key: 'queues',
        name: 'Filas de jobs (BullMQ)',
        group: 'INFRA',
        state: 'DEGRADED',
        latencyMs: null,
        detail: '2 job(s) com falha.',
      },
      {
        key: 'whatsapp',
        name: 'WhatsApp (Evolution)',
        group: 'INTEGRATION',
        state: 'OK',
        latencyMs: 30,
        detail: 'Instância conectada.',
      },
      {
        key: 'email',
        name: 'E-mail (Resend)',
        group: 'INTEGRATION',
        state: 'NOT_CONFIGURED',
        latencyMs: null,
        detail: 'Sem chave.',
      },
      {
        key: 'ai-gateway',
        name: 'Gateway de IA',
        group: 'AI',
        state: 'DOWN',
        latencyMs: null,
        detail: 'Todas as 79 chamadas falharam: os provedores recusaram as chaves.',
      },
    ],
    runtime: {
      revision: 'a1b2c3d4e5f6a7b8',
      environment: 'production',
      nodeVersion: 'v22.22.0',
      startedAt: '2026-11-30T10:00:00.000Z',
      uptimeSeconds: 18_000,
      memoryRssMb: 210,
      heapUsedMb: 100,
      heapTotalMb: 120,
      loadAverage: [0.5, 0.4, 0.3],
      cpuCount: 4,
      timezone: 'America/Sao_Paulo',
    },
    queues: [
      {
        name: 'student-follow-up',
        label: 'Acompanhamento do aluno',
        waiting: 1,
        active: 0,
        delayed: 3,
        failed: 2,
        completed: 10,
        paused: false,
      },
      {
        name: 'dead-letter',
        label: 'Falhas definitivas (dead letter)',
        waiting: 268,
        active: 0,
        delayed: 0,
        failed: 0,
        completed: 0,
        paused: false,
      },
      {
        name: 'sanity',
        label: 'Verificação de saúde',
        waiting: 0,
        active: 0,
        delayed: 0,
        failed: 0,
        completed: 1,
        paused: true,
      },
    ],
    failedJobs: [
      {
        queue: 'student-follow-up',
        queueLabel: 'Acompanhamento do aluno',
        id: 'care_daily_1',
        name: 'care-daily',
        reason: 'tier STANDARD indisponível',
        attempts: 3,
        failedAt: '2026-11-30T14:00:00.000Z',
      },
    ],
    ai: {
      vendors: [],
      errors: [
        {
          vendor: 'TODAS_AS_ROTAS',
          model: '-',
          errorCode: 'VENDOR_AUTH',
          count: 79,
          lastAt: '2026-11-30T14:00:00.000Z',
        },
      ],
      calls24h: 79,
      failed24h: 79,
    },
    outbox: { pending: 0, oldestPendingAt: null, stuckDeliveries: 0 },
  },
  meta: { generatedAt: '2026-11-30T15:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  api.getSystemOps.mockResolvedValue(ops);
  getSystemSummary.mockReset();
  getSystemSummary.mockResolvedValue(systemResponse);
  for (const fn of [
    api.retryFailedJob,
    api.removeFailedJob,
    api.retryAllFailed,
    api.setQueuePaused,
  ]) {
    fn.mockResolvedValue({ data: { message: 'Feito.' } });
  }
});

describe('HealthDashboard', () => {
  it('resume a situação e mostra cada peça agrupada', async () => {
    render(<HealthDashboard />);
    const summary = await screen.findByRole('region', { name: 'Resumo do sistema' });
    expect(summary).toHaveTextContent('Fora do ar');
    expect(summary).toHaveTextContent('a1b2c3d');
    expect(summary).toHaveTextContent('Filas de jobs, Gateway de IA');
    const ai = screen.getByRole('region', { name: 'Inteligência artificial' });
    expect(ai).toHaveTextContent('recusaram as chaves');
    expect(screen.getByRole('region', { name: 'Servidor da API' })).toHaveTextContent(
      'a1b2c3d4e5f6',
    );
    expect(await screen.findByText('Todas as rotas')).toBeVisible();
  });
});

describe('QueuesDashboard', () => {
  it('não soma o registro de falhas definitivas ao que está esperando', async () => {
    render(<QueuesDashboard />);
    const summary = await screen.findByRole('region', { name: 'Resumo das filas' });
    expect(summary).toHaveTextContent('Aguardando1');
    expect(screen.getByText('Registro')).toBeVisible();
    expect(screen.getByText('Pausada')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Reprocessar/ })).toBeNull();
  });

  it('reprocessa um job e descarta outro com confirmação', async () => {
    render(<QueuesDashboard canOperate />);
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Reprocessar job care_daily_1 de Acompanhamento do aluno',
      }),
    );
    await waitFor(() =>
      expect(api.retryFailedJob).toHaveBeenCalledWith('student-follow-up', 'care_daily_1'),
    );
    expect(await screen.findByText('Feito.')).toBeVisible();

    await userEvent.click(
      screen.getByRole('button', { name: 'Descartar job care_daily_1 de Acompanhamento do aluno' }),
    );
    const dialog = screen.getByRole('dialog');
    await userEvent.click(within(dialog).getByRole('button', { name: 'Descartar' }));
    await waitFor(() =>
      expect(api.removeFailedJob).toHaveBeenCalledWith('student-follow-up', 'care_daily_1'),
    );
  });

  it('pausa com confirmação e retoma direto', async () => {
    render(<QueuesDashboard canOperate />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Pausar Acompanhamento do aluno' }),
    );
    await userEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Pausar' }),
    );
    await waitFor(() => expect(api.setQueuePaused).toHaveBeenCalledWith('student-follow-up', true));
    await userEvent.click(screen.getByRole('button', { name: 'Retomar Verificação de saúde' }));
    await waitFor(() => expect(api.setQueuePaused).toHaveBeenCalledWith('sanity', false));
    expect(screen.queryByRole('button', { name: /Falhas definitivas/ })).toBeNull();
  });
});
