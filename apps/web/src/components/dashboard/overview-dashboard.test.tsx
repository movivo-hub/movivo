import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ControlCenterMetric,
  OverviewDigestResponse,
  OverviewTab,
  OverviewTile,
} from '@movivo/shared';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { overviewResponse } from '../../../test/control-center-fixtures';

const { getOverviewDigest } = vi.hoisted(() => ({ getOverviewDigest: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getOverviewDigest,
}));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { OverviewDashboard } from './overview-dashboard';

const count = (value: number | null): ControlCenterMetric => ({
  value,
  unit: 'COUNT',
  status: value === null ? 'UNAVAILABLE' : 'AVAILABLE',
  definition: 'Definição do número.',
});

const tile = (label: string, value: number | null, over: Partial<OverviewTile> = {}) => ({
  label,
  metric: count(value),
  text: null,
  tone: 'NEUTRAL' as const,
  href: '/dashboard/alunos',
  ...over,
});

function tab(key: string, label: string, href: string, tiles: OverviewTile[]): OverviewTab {
  return {
    key,
    label,
    href,
    caption: `Distribuição de ${label}`,
    segmentUnit: 'COUNT',
    segments: [
      { label: 'Primeira fatia', value: 6, tone: 'OK' },
      { label: 'Segunda fatia', value: 2, tone: 'NEUTRAL' },
    ],
    tiles,
  };
}

const four = (prefix: string, href: string) =>
  [1, 2, 3, 4].map((n) => tile(`${prefix} ${n}`, n * 10, { href }));

const digest: OverviewDigestResponse = {
  data: {
    pillars: overviewResponse.data.pillars,
    kpis: [
      {
        key: 'mrr',
        label: 'Receita recorrente (MRR)',
        metric: { value: 1200, unit: 'BRL', status: 'AVAILABLE', definition: 'MRR.' },
        previous: 1000,
        comparedTo: 'mês passado',
        better: 'UP',
        href: '/dashboard/financeiro',
      },
      {
        key: 'paying',
        label: 'Alunos pagantes',
        metric: count(12),
        previous: 14,
        comparedTo: 'mês passado',
        better: 'UP',
        href: '/dashboard/financeiro',
      },
      {
        key: 'signups',
        label: 'Novos cadastros (30 dias)',
        metric: count(53),
        previous: 0,
        comparedTo: '30 dias anteriores',
        better: 'UP',
        href: '/dashboard/analytics',
      },
      {
        key: 'workouts',
        label: 'Treinos registrados (7 dias)',
        metric: count(21),
        previous: 14,
        comparedTo: '7 dias anteriores',
        better: 'UP',
        href: '/dashboard/alunos',
      },
    ],
    revenue: [
      {
        month: '2026-10',
        mrrCents: 100000,
        receivedCents: 90000,
        resultCents: 10000,
        payingSubscribers: 10,
      },
      {
        month: '2026-11',
        mrrCents: 120000,
        receivedCents: 80000,
        resultCents: -5000,
        payingSubscribers: 12,
      },
    ],
    categories: [
      {
        pillar: 'STUDENTS',
        tabs: [
          tab('base', 'Base', '/dashboard/alunos', [
            tile('Alunos cadastrados', 27),
            tile('Novos (30 dias)', 5),
            tile('Em trial', 4),
            tile('Em risco', null),
          ]),
          tab('fila', 'Fila', '/dashboard/fila', four('Fila', '/dashboard/fila')),
        ],
      },
      {
        pillar: 'FINANCE',
        tabs: [
          tab(
            'receita',
            'Receita',
            '/dashboard/financeiro',
            four('Receita', '/dashboard/financeiro'),
          ),
        ],
      },
      {
        pillar: 'MARKETING',
        tabs: [
          tab(
            'aquisicao',
            'Aquisição',
            '/dashboard/analytics',
            four('Aquisição', '/dashboard/analytics'),
          ),
        ],
      },
      {
        pillar: 'AI',
        tabs: [
          tab(
            'modelos',
            'Modelos',
            '/dashboard/ia/agentes',
            four('Modelos', '/dashboard/ia/agentes'),
          ),
        ],
      },
      {
        pillar: 'SYSTEM',
        tabs: [
          tab('saude', 'Saúde', '/dashboard/sistema', [
            tile('Disponibilidade', 99),
            tile('Margem de erro usada', 40),
            tile('WhatsApp', null, {
              text: 'Desconectado',
              tone: 'CRITICAL',
              href: '/dashboard/sistema/integracao',
            }),
            tile('Jobs com falha', 0, { href: '/dashboard/sistema/filas' }),
          ]),
        ],
      },
    ],
  },
  meta: overviewResponse.meta,
};

beforeEach(() => {
  getOverviewDigest.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('OverviewDashboard (atalhos por categoria)', () => {
  it('indicadores do topo mostram valor, variação e levam à tela de destino', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    expect(await screen.findByRole('heading', { name: 'Visão Geral' })).toBeVisible();

    const kpis = screen.getByRole('region', { name: 'Indicadores principais' });
    const mrr = within(kpis).getByRole('link', { name: /Receita recorrente \(MRR\)/ });
    expect(mrr).toHaveAttribute('href', '/dashboard/financeiro');
    expect(mrr).toHaveTextContent(/R\$\s?1\.200,00/);
    expect(mrr).toHaveTextContent('20%');
    expect(mrr).toHaveTextContent(/\+R\$\s?200 vs\. mês passado/);

    const paying = within(kpis).getByRole('link', { name: /Alunos pagantes/ });
    expect(paying).toHaveTextContent('−2');
    expect(within(paying).getByText(/de queda/)).toBeInTheDocument();

    expect(within(kpis).getByRole('link', { name: /Novos cadastros/ })).toHaveTextContent(
      'sem base',
    );
  });

  it('gráfico de receita alterna a série e descreve os meses para leitor de tela', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    const chart = await screen.findByRole('region', { name: /Receita ao longo do tempo/ });
    expect(within(chart).getByText(/^R\$\s?1\.200,00$/)).toBeVisible();

    await userEvent.click(within(chart).getByRole('tab', { name: 'Resultado' }));
    expect(within(chart).getByRole('tab', { name: 'Resultado' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(chart).getByText(/^(−|-)R\$\s?50,00$/)).toBeVisible();
    expect(within(chart).getByText(/Resultado do mês nos últimos 2 meses/)).toBeInTheDocument();
  });

  it('seis cartões do mesmo formato: semáforo e uma categoria por cartão', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    await screen.findByRole('heading', { name: 'Visão Geral' });
    for (const name of ['Atenção agora', 'Alunos', 'Financeiro', 'Marketing', 'IA', 'Sistema']) {
      expect(screen.getByRole('region', { name })).toBeVisible();
    }
  });

  it('abas trocam os números da categoria e cada número é um atalho', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    const alunos = await screen.findByRole('region', { name: 'Alunos' });

    expect(within(alunos).getByRole('link', { name: /Alunos cadastrados/ })).toHaveTextContent(
      '27',
    );
    expect(within(alunos).getByRole('link', { name: /Em risco/ })).toHaveTextContent('—');

    await userEvent.click(within(alunos).getByRole('tab', { name: 'Fila' }));
    const first = within(alunos).getByRole('link', { name: /Fila 1/ });
    expect(first).toHaveAttribute('href', '/dashboard/fila');
    expect(within(alunos).getByRole('link', { name: 'Abrir fila' })).toHaveAttribute(
      'href',
      '/dashboard/fila',
    );

    within(alunos).getByRole('tab', { name: 'Fila' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(within(alunos).getByRole('tab', { name: 'Base' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('estado não numérico vem em texto e a barra tem descrição acessível', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    const sistema = await screen.findByRole('region', { name: 'Sistema' });
    expect(within(sistema).getByRole('link', { name: /WhatsApp/ })).toHaveTextContent(
      'Desconectado',
    );
    expect(
      within(sistema).getByRole('img', {
        name: 'Distribuição de Saúde. Primeira fatia: 6; Segunda fatia: 2.',
      }),
    ).toBeInTheDocument();
  });

  it('"Atenção agora" põe o que pede ação primeiro, com o motivo do servidor', async () => {
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    const card = await screen.findByRole('region', { name: 'Atenção agora' });
    const links = within(card).getAllByRole('link');
    const states = links.map((link) => link.textContent ?? '');
    const firstOk = states.findIndex(
      (text) => text.includes('Tudo certo') || text.includes('Nenhum sinal'),
    );
    const lastAlert = states.findLastIndex((text) => !text.includes('Nenhum sinal'));
    expect(firstOk === -1 || lastAlert < firstOk).toBe(true);
  });

  it('sem Financeiro, não mostra o gráfico de receita', async () => {
    getOverviewDigest.mockResolvedValue({ ...digest, data: { ...digest.data, revenue: [] } });
    render(<OverviewDashboard />);
    await screen.findByRole('heading', { name: 'Visão Geral' });
    expect(screen.queryByRole('region', { name: /Receita ao longo do tempo/ })).toBeNull();
  });

  it('em 403 mostra o aviso de acesso sem oferecer nova tentativa', async () => {
    getOverviewDigest.mockRejectedValue(new ControlCenterApiError(403, 'Sem acesso.'));
    render(<OverviewDashboard />);
    expect(
      await screen.findByRole('heading', { name: 'Este setor não faz parte do seu acesso' }),
    ).toBeVisible();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('mantém o último dado válido e avisa quando a atualização seguinte falha', async () => {
    getOverviewDigest
      .mockResolvedValueOnce(digest)
      .mockRejectedValueOnce(new ControlCenterApiError(500, 'Servidor indisponível.'));
    render(<OverviewDashboard />);
    await userEvent.click(await screen.findByRole('button', { name: 'Atualizar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A última atualização falhou: Servidor indisponível.',
    );
    expect(screen.getByRole('region', { name: 'Financeiro' })).toBeVisible();
  });

  it('atualiza sozinha a cada minuto enquanto a aba está visível, e pausa quando oculta', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    getOverviewDigest.mockResolvedValue(digest);
    render(<OverviewDashboard />);
    await screen.findByRole('heading', { name: 'Visão Geral' });
    expect(getOverviewDigest).toHaveBeenCalledTimes(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getOverviewDigest).toHaveBeenCalledTimes(2);

    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(getOverviewDigest).toHaveBeenCalledTimes(2);
    visibility.mockRestore();
  });
});
