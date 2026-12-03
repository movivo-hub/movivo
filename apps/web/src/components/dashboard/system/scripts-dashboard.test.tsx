import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ControlCenterScript, ControlCenterScriptsResponse } from '@movivo/shared';

import type * as ControlCenterApi from '@/lib/control-center-api';

import { controlCenterMeta } from '../../../../test/control-center-fixtures';

const { searchScriptTargets } = vi.hoisted(() => ({ searchScriptTargets: vi.fn() }));
vi.mock('@/lib/system-api', () => ({ searchScriptTargets }));

const { getSystemScripts, runSystemScript } = vi.hoisted(() => ({
  getSystemScripts: vi.fn(),
  runSystemScript: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getSystemScripts,
  runSystemScript,
}));

import { ControlCenterApiError } from '@/lib/control-center-api';

import { ScriptsDashboard } from './scripts-dashboard';

function script(overrides: Partial<ControlCenterScript>): ControlCenterScript {
  return {
    id: 'workout-daily-scan',
    name: 'Link diário de treino',
    description: 'Envia por WhatsApp o link do treino do dia.',
    kind: 'CRON',
    schedule: 'Todo dia às 04:00 (fuso de cada aluno)',
    runEffect: 'Envia agora o link de treino de hoje aos alunos elegíveis.',
    runnable: true,
    command: null,
    notRunnableReason: null,
    lastRun: null,
    ...overrides,
  };
}

function response(scripts: ControlCenterScript[]): ControlCenterScriptsResponse {
  return { data: { scripts }, meta: controlCenterMeta };
}

const CRON = script({});
const TERMINAL = script({
  id: 'reset-staff-mfa',
  name: 'Zerar MFA de conta interna',
  description: 'Remove o segundo fator de uma conta interna.',
  kind: 'TERMINAL',
  schedule: null,
  runEffect: null,
  runnable: false,
  command: 'node dist/scripts/reset-staff-mfa.js <email>',
  notRunnableReason: 'Recuperação de acesso: por desenho, não existe caminho pela interface.',
});

beforeEach(() => {
  getSystemScripts.mockReset();
  runSystemScript.mockReset();
  vi.useRealTimers();
});

describe('ScriptsDashboard', () => {
  it('lista nome, descrição, agenda, próximo disparo e as últimas execuções de cada cron', async () => {
    getSystemScripts.mockResolvedValue(
      response([
        script({
          nextRunAt: new Date(Date.now() + 30 * 60_000).toISOString(),
          lastAutoRun: {
            state: 'FAILED',
            at: new Date().toISOString(),
            summary: 'Timeout no banco',
          },
        }),
        TERMINAL,
      ]),
    );
    render(<ScriptsDashboard />);

    const table = await screen.findByRole('table', { name: 'Crons' });
    expect(within(table).getByText('Link diário de treino')).toBeVisible();
    expect(screen.getByText('Envia por WhatsApp o link do treino do dia.')).toBeVisible();
    expect(screen.getByText('Todo dia às 04:00 (fuso de cada aluno)')).toBeVisible();
    expect(screen.getByText('próxima varredura em 30 min')).toBeVisible();
    expect(screen.getByText('Timeout no banco')).toBeVisible();
    expect(screen.getByText(/1 cron\(s\) com falha/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Executar Link diário de treino' })).toBeEnabled();
  });

  it('separa crons, rotinas e terminal em abas; terminal mostra o comando e não executa', async () => {
    const user = userEvent.setup();
    getSystemScripts.mockResolvedValue(response([CRON, TERMINAL]));
    render(<ScriptsDashboard />);

    expect(await screen.findByText('Link diário de treino')).toBeVisible();
    expect(screen.queryByText('Zerar MFA de conta interna')).toBeNull();

    await user.click(screen.getByRole('tab', { name: 'Terminal (1)' }));
    expect(screen.getByText('Zerar MFA de conta interna')).toBeVisible();
    expect(screen.getByText('node dist/scripts/reset-staff-mfa.js <email>')).toBeVisible();
    expect(screen.getByText(/não existe caminho pela interface/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Executar Zerar MFA de conta interna' }),
    ).toBeNull();
  });

  it('mostra o histórico de execuções manuais com quem acionou', async () => {
    getSystemScripts.mockResolvedValue({
      ...response([CRON]),
      data: {
        scripts: [CRON],
        history: [
          {
            at: new Date().toISOString(),
            scriptId: CRON.id,
            scriptName: CRON.name,
            kind: 'CRON',
            status: 'ENQUEUED',
            actorName: 'Rodrigo',
          },
        ],
      },
    });
    render(<ScriptsDashboard />);
    const panel = await screen.findByRole('region', { name: 'Execuções manuais recentes' });
    expect(within(panel).getByText(/Rodrigo · enfileirado/)).toBeVisible();
  });

  it('só executa depois da confirmação, avisa que o agendamento não muda e atualiza a lista', async () => {
    const user = userEvent.setup();
    getSystemScripts.mockResolvedValueOnce(response([CRON])).mockResolvedValue(
      response([
        script({
          lastRun: {
            state: 'COMPLETED',
            at: '2026-10-12T21:00:00.000Z',
            summary: '10 elegíveis · 4 enviados',
          },
        }),
      ]),
    );
    runSystemScript.mockResolvedValue({
      data: {
        id: 'workout-daily-scan',
        status: 'ENQUEUED',
        message: 'Execução enfileirada (job-1).',
      },
      meta: controlCenterMeta,
    });
    render(<ScriptsDashboard />);

    await user.click(await screen.findByRole('button', { name: 'Executar Link diário de treino' }));
    expect(runSystemScript).not.toHaveBeenCalled();

    const dialog = await screen.findByRole('dialog', { hidden: true });
    expect(within(dialog).getByText(/O agendamento padrão não é alterado/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Executar agora' }));

    expect(runSystemScript).toHaveBeenCalledWith('workout-daily-scan', undefined);
    expect(await screen.findByText('Execução enfileirada (job-1).')).toBeVisible();
    expect(await screen.findByText('10 elegíveis · 4 enviados')).toBeVisible();
    expect(screen.getAllByText('Concluído')[0]).toBeVisible();
  });

  it('desabilita o botão e faz polling enquanto a execução manual está em andamento', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const running = response([
      script({ lastRun: { state: 'RUNNING', at: '2026-10-12T21:00:00.000Z', summary: null } }),
    ]);
    const done = response([
      script({
        lastRun: { state: 'COMPLETED', at: '2026-10-12T21:00:05.000Z', summary: '1 elegíveis' },
      }),
    ]);
    getSystemScripts.mockResolvedValueOnce(running).mockResolvedValue(done);
    render(<ScriptsDashboard />);

    expect(await screen.findByText('Executando')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Executar Link diário de treino' })).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(3_100);
    });
    expect((await screen.findAllByText('Concluído'))[0]).toBeVisible();
    expect(screen.getByRole('button', { name: 'Executar Link diário de treino' })).toBeEnabled();
  });

  it('mostra o erro do backend dentro da confirmação (ex.: já em execução)', async () => {
    const user = userEvent.setup();
    getSystemScripts.mockResolvedValue(response([CRON]));
    runSystemScript.mockRejectedValue(
      new Error('Este script já está em execução. Aguarde terminar.'),
    );
    render(<ScriptsDashboard />);

    await user.click(await screen.findByRole('button', { name: 'Executar Link diário de treino' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.click(within(dialog).getByRole('button', { name: 'Executar agora' }));

    expect(await within(dialog).findByText(/já está em execução/)).toBeInTheDocument();
  });

  it('sem acesso: mostra o estado de setor fora do papel', async () => {
    getSystemScripts.mockRejectedValue(
      new ControlCenterApiError(403, 'Seu papel não pode acessar este setor.'),
    );
    render(<ScriptsDashboard />);
    expect(await screen.findByText('Este setor não faz parte do seu acesso')).toBeVisible();
  });
});

describe('ScriptsDashboard: alunos específicos, comandos e VPS', () => {
  const ANA = '33333333-3333-4333-8333-333333333333';

  it('cron "por aluno" executa só para os alunos escolhidos', async () => {
    const user = userEvent.setup();
    searchScriptTargets.mockResolvedValue({
      data: { students: [{ id: ANA, name: 'Ana Souza', eligible: true }] },
      meta: controlCenterMeta,
    });
    getSystemScripts.mockResolvedValue(response([script({ targetable: true })]));
    runSystemScript.mockResolvedValue({
      data: { id: 'workout-daily-scan', status: 'ENQUEUED', message: 'Para 1 aluno.' },
      meta: controlCenterMeta,
    });
    render(<ScriptsDashboard />);

    expect(await screen.findByText('por aluno')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Executar Link diário de treino' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.click(within(dialog).getByLabelText(/Alunos específicos/));
    await user.click(await within(dialog).findByRole('checkbox'));
    await user.click(within(dialog).getByRole('button', { name: 'Executar para 1 aluno(s)' }));

    expect(runSystemScript).toHaveBeenCalledWith('workout-daily-scan', [ANA]);
  });

  it('sem escolher ninguém, não executa', async () => {
    const user = userEvent.setup();
    searchScriptTargets.mockResolvedValue({ data: { students: [] }, meta: controlCenterMeta });
    getSystemScripts.mockResolvedValue(response([script({ targetable: true })]));
    render(<ScriptsDashboard />);
    await user.click(await screen.findByRole('button', { name: 'Executar Link diário de treino' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.click(within(dialog).getByLabelText(/Alunos específicos/));
    await user.click(within(dialog).getByRole('button', { name: 'Executar para 0 aluno(s)' }));
    expect(runSystemScript).not.toHaveBeenCalled();
    expect(await within(dialog).findByText('Escolha ao menos um aluno.')).toBeInTheDocument();
  });

  it('script de terminal com argumentos monta o comando', async () => {
    const user = userEvent.setup();
    getSystemScripts.mockResolvedValue(
      response([
        script({
          id: 'gen-link',
          name: 'Link mágico',
          kind: 'TERMINAL',
          schedule: null,
          runEffect: null,
          runnable: false,
          command: 'tsx gen.ts <telefone>',
          notRunnableReason: 'Só no terminal.',
          params: [
            { token: '<telefone>', label: 'Telefone do aluno', kind: 'PHONE', required: true },
          ],
        }),
      ]),
    );
    render(<ScriptsDashboard />);
    await user.click(await screen.findByRole('tab', { name: 'Terminal (1)' }));
    await user.click(screen.getByRole('button', { name: 'Montar comando de Link mágico' }));
    const dialog = await screen.findByRole('dialog', { hidden: true });
    await user.type(within(dialog).getByLabelText('Telefone do aluno'), '5511912345678');
    expect(within(dialog).getByLabelText('Comando montado')).toHaveTextContent(
      'tsx gen.ts 5511912345678',
    );
  });

  it('aba VPS lista os agendamentos do systemd com o comando', async () => {
    const user = userEvent.setup();
    getSystemScripts.mockResolvedValue(
      response([
        script({
          id: 'timer-backup',
          name: 'Backup diário',
          kind: 'HOST_TIMER',
          schedule: 'Todo dia às 03:30',
          runEffect: null,
          runnable: false,
          command: 'sudo systemctl start movivo-backup.service',
        }),
      ]),
    );
    render(<ScriptsDashboard />);
    await user.click(await screen.findByRole('tab', { name: 'VPS (1)' }));
    expect(screen.getByText('sudo systemctl start movivo-backup.service')).toBeVisible();
  });
});
