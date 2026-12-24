import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { DEFAULT_BEHAVIOR_FLAGS, type BehaviorFlagsResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const meta = {
  generatedAt: '2026-12-16T15:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};

const sys = vi.hoisted(() => ({ getBehaviorFlags: vi.fn(), setBehaviorFlags: vi.fn() }));
vi.mock('@/lib/system-api', () => sys);

import { BehaviorFlagsDashboard } from './behavior-flags-dashboard';

function response(canWrite: boolean, flags = DEFAULT_BEHAVIOR_FLAGS): BehaviorFlagsResponse {
  return { data: { flags: { ...flags }, canWrite }, meta };
}

beforeEach(() => {
  for (const fn of Object.values(sys)) fn.mockReset();
});

describe('BehaviorFlagsDashboard', () => {
  it('mostra cada chave com o valor em vigor marcado', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(true));
    render(<BehaviorFlagsDashboard />);

    const group = await screen.findByRole('group', { name: 'Qualidade das respostas' });
    expect(within(group).getByRole('button', { name: 'Atual' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(within(group).getByRole('button', { name: 'Nova' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(screen.getByRole('group', { name: 'Motor do chat' })).toBeInTheDocument();
  });

  it('troca a chave e recarrega os valores', async () => {
    sys.getBehaviorFlags
      .mockResolvedValueOnce(response(true))
      .mockResolvedValue(
        response(true, { ...DEFAULT_BEHAVIOR_FLAGS, conversationEngine: 'agent' }),
      );
    sys.setBehaviorFlags.mockResolvedValue(response(true));
    render(<BehaviorFlagsDashboard />);

    const group = await screen.findByRole('group', { name: 'Motor do chat' });
    await userEvent.click(within(group).getByRole('button', { name: 'Novo' }));

    expect(sys.setBehaviorFlags).toHaveBeenCalledWith({ conversationEngine: 'agent' });
    expect(await screen.findByText('Motor do chat: alterado.')).toBeInTheDocument();
    await waitFor(() => expect(sys.getBehaviorFlags).toHaveBeenCalledTimes(2));
  });

  it('não chama a API ao clicar no valor que já está em vigor', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(true));
    render(<BehaviorFlagsDashboard />);

    const group = await screen.findByRole('group', { name: 'Contexto da conversa' });
    await userEvent.click(within(group).getByRole('button', { name: 'Atual' }));

    expect(sys.setBehaviorFlags).not.toHaveBeenCalled();
  });

  it('avisa quando a troca falha', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(true));
    sys.setBehaviorFlags.mockRejectedValue(new Error('Servidor indisponível.'));
    render(<BehaviorFlagsDashboard />);

    const group = await screen.findByRole('group', { name: 'Qualidade das respostas' });
    await userEvent.click(within(group).getByRole('button', { name: 'Nova' }));

    expect(await screen.findByText('Servidor indisponível.')).toBeInTheDocument();
  });

  it('usa mensagem padrão quando a falha não traz texto', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(true));
    sys.setBehaviorFlags.mockRejectedValue('falhou');
    render(<BehaviorFlagsDashboard />);

    const group = await screen.findByRole('group', { name: 'Qualidade das respostas' });
    await userEvent.click(within(group).getByRole('button', { name: 'Nova' }));

    expect(await screen.findByText('Não foi possível alterar.')).toBeInTheDocument();
  });

  it('deixa só ver quando a pessoa não pode trocar', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(false));
    render(<BehaviorFlagsDashboard />);

    expect(
      await screen.findByText('Só o administrador pode trocar estas chaves.'),
    ).toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Motor do chat' });
    expect(within(group).getByRole('button', { name: 'Novo' })).toBeDisabled();
  });

  it('tenta carregar de novo depois de um erro', async () => {
    sys.getBehaviorFlags
      .mockRejectedValueOnce(new Error('Falha ao carregar.'))
      .mockResolvedValue(response(true));
    render(<BehaviorFlagsDashboard />);

    await userEvent.click(await screen.findByRole('button', { name: /tentar novamente/i }));

    expect(await screen.findByRole('group', { name: 'Motor do chat' })).toBeInTheDocument();
  });

  it('atualiza os valores pelo cabeçalho', async () => {
    sys.getBehaviorFlags.mockResolvedValue(response(true));
    render(<BehaviorFlagsDashboard />);

    await screen.findByRole('group', { name: 'Motor do chat' });
    await userEvent.click(screen.getByRole('button', { name: /atualizar/i }));

    await waitFor(() => expect(sys.getBehaviorFlags).toHaveBeenCalledTimes(2));
  });
});
