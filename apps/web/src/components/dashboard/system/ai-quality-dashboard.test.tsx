import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { AiQualityResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sys = vi.hoisted(() => ({ getAiQuality: vi.fn() }));
vi.mock('@/lib/system-api', () => sys);

import { AiQualityDashboard } from './ai-quality-dashboard';

const score = (over: Partial<AiQualityResponse['data']['scores'][number]>) => ({
  week: null,
  flow: null,
  reviewed: 4,
  judged: 2,
  needsReview: 1,
  accuracy: 4.5,
  depth: 3.25,
  clarity: null,
  ...over,
});

const filled: AiQualityResponse = {
  data: {
    periodDays: 30,
    chat: { replies: 20, fixed: [{ kind: 'FIXED_TECHNICAL', total: 5 }] },
    cost: { totalBrl: 12.5, students: 5, averageBrl: 2.5, medianBrl: 2, p95Brl: 4 },
    scores: [
      score({ flow: 'training' }),
      score({ week: '2026-12-14' }),
      score({ week: '2026-12-14', flow: 'training', accuracy: 1.5 }),
    ],
    weeks: [
      {
        week: '2026-12-14',
        replies: 20,
        fixedReplies: 5,
        calls: 50,
        corrections: 5,
        costBrl: 10,
        students: 4,
      },
    ],
    tasks: [
      {
        taskId: 'conversation.agent',
        calls: 50,
        failed: 1,
        corrections: 5,
        p50Ms: 4200,
        p95Ms: null,
        costBrl: 10,
      },
    ],
  },
  meta: {
    generatedAt: '2026-12-21T15:00:00.000Z',
    timezone: 'America/Sao_Paulo',
    dataQuality: [],
  },
};
const empty: AiQualityResponse = {
  ...filled,
  data: {
    periodDays: 30,
    chat: { replies: 0, fixed: [] },
    cost: { totalBrl: 0, students: 0, averageBrl: null, medianBrl: null, p95Brl: null },
    scores: [],
    weeks: [],
    tasks: [],
  },
};

beforeEach(() => sys.getAiQuality.mockReset());

describe('AiQualityDashboard', () => {
  it('mostra texto fixo, correções, custo, notas e tarefas do período', async () => {
    sys.getAiQuality.mockResolvedValue(filled);
    render(<AiQualityDashboard />);

    const summary = await screen.findByRole('region', { name: 'Indicadores do período' });
    expect(within(summary).getByText('5 de 20 respostas')).toBeInTheDocument();
    expect(within(summary).getByText('5 de 50 chamadas')).toBeInTheDocument();
    expect(within(summary).getByText('R$ 2,50')).toBeInTheDocument();

    const flows = screen.getByRole('table', { name: 'Notas por tipo de mensagem' });
    const training = within(flows).getByRole('row', { name: /Acompanhamento do treino/ });
    expect(within(training).getByText('4,5')).toBeInTheDocument();
    expect(within(training).getByText('sem nota')).toBeInTheDocument();

    const weeks = screen.getByRole('table', { name: 'Indicadores por semana' });
    expect(within(weeks).getByRole('row', { name: /14\/12\/2026/ })).toHaveTextContent('R$ 2,50');
    const tasks = screen.getByRole('table', { name: 'Tarefas da IA' });
    expect(within(tasks).getByText('4.200 ms')).toBeInTheDocument();
    expect(screen.getByText('Falha ao montar a resposta')).toBeInTheDocument();
  });

  it('filtra as notas semanais pelo tipo de mensagem', async () => {
    sys.getAiQuality.mockResolvedValue(filled);
    render(<AiQualityDashboard />);

    const weekly = () => screen.getByRole('table', { name: 'Notas por semana' });
    await screen.findByRole('table', { name: 'Notas por semana' });
    expect(within(weekly()).getByText('4,5')).toBeInTheDocument();

    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Filtrar por tipo de mensagem' }),
      'Acompanhamento do treino',
    );
    expect(within(weekly()).getByText('1,5')).toBeInTheDocument();
  });

  it('troca o período e busca de novo', async () => {
    sys.getAiQuality.mockResolvedValue(empty);
    render(<AiQualityDashboard />);

    expect(await screen.findByText('Nenhum texto fixo enviado neste período.')).toBeInTheDocument();
    expect(sys.getAiQuality).toHaveBeenLastCalledWith(30, expect.any(AbortSignal));
    await userEvent.click(screen.getByRole('radio', { name: '90 dias' }));
    expect(sys.getAiQuality).toHaveBeenLastCalledWith(90, expect.any(AbortSignal));
  });

  it('permite tentar de novo depois de um erro e atualizar pelo cabeçalho', async () => {
    sys.getAiQuality.mockRejectedValueOnce(new Error('caiu')).mockResolvedValue(empty);
    render(<AiQualityDashboard />);

    await userEvent.click(await screen.findByRole('button', { name: /tentar/i }));
    await userEvent.click(await screen.findByRole('button', { name: /atualizar/i }));
    expect(sys.getAiQuality).toHaveBeenCalledTimes(3);
  });
});
