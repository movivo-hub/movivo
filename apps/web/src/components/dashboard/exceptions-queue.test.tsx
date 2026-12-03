import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExceptionListItem } from '@movivo/shared';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getExceptions, resolveException } = vi.hoisted(() => ({
  getExceptions: vi.fn(),
  resolveException: vi.fn(),
}));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getExceptions,
  resolveException,
}));

import { ExceptionsQueue } from './exceptions-queue';

const item = (over: Partial<ExceptionListItem> = {}): ExceptionListItem => ({
  id: '11111111-1111-4111-8111-111111111111',
  kind: 'SAFETY',
  priority: 'URGENT',
  status: 'OPEN',
  domain: 'MEDICAL',
  summary: 'Sinal de segurança: CHEST_PAIN (EMERGENCY).',
  createdAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
  assignedStaffId: null,
  reviewUrgency: null,
  autoReleaseAt: null,
  studentId: '22222222-2222-4222-8222-222222222222',
  studentName: 'Ana Souza',
  canResolve: true,
  ...over,
});

beforeEach(() => {
  getExceptions.mockReset();
  resolveException.mockReset();
});

describe('ExceptionsQueue', () => {
  it('Alertas lista os casos com tipo, prioridade, domínio e idade, e o ícone de detalhes', async () => {
    getExceptions.mockResolvedValue([item()]);
    render(<ExceptionsQueue scope="ALERTS" />);

    const row = (await screen.findByText('Ana Souza')).closest('li') as HTMLElement;
    expect(row).toHaveTextContent('Sinal de segurança');
    expect(row).toHaveTextContent('Urgente');
    expect(row).toHaveTextContent('Médico');
    expect(row).toHaveTextContent('há 3 h');
    expect(row).toHaveTextContent('Dor no peito (emergência)');
    expect(row.textContent).not.toMatch(/CHEST_PAIN|EMERGENCY/);
    expect(
      within(row).getByRole('link', { name: 'Ver detalhes: Sinal de segurança de Ana Souza' }),
    ).toHaveAttribute('href', '/dashboard/alertas/11111111-1111-4111-8111-111111111111');
    expect(getExceptions).toHaveBeenCalledWith('OPEN', 'ALERTS', expect.anything());
    expect(screen.queryByText(/Monitoramento dos casos extremos/)).toBeNull();
  });

  it('encerra pelo ícone, com a nota num modal, sem abrir o caso', async () => {
    getExceptions.mockResolvedValue([item()]);
    resolveException.mockResolvedValue({ id: item().id, status: 'RESOLVED' });
    render(<ExceptionsQueue scope="ALERTS" />);
    await userEvent.click(
      await screen.findByRole('button', { name: 'Encerrar caso: Sinal de segurança de Ana Souza' }),
    );
    const dialog = await screen.findByRole('dialog', { name: 'Encerrar caso' });
    const confirm = within(dialog).getByRole('button', { name: 'Encerrar' });
    expect(confirm).toBeDisabled();
    await userEvent.type(within(dialog).getByRole('textbox'), 'Falei com o aluno, está bem.');
    getExceptions.mockResolvedValue([]);
    await userEvent.click(confirm);
    expect(resolveException).toHaveBeenCalledWith(item().id, 'Falei com o aluno, está bem.');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('o tipo mostra o motivo real do alerta, não a categoria interna', async () => {
    getExceptions.mockResolvedValue([
      item({
        id: '33333333-3333-4333-8333-333333333333',
        kind: 'NO_APPLICABLE_POLICY',
        priority: 'NORMAL',
        source: 'MESSAGE_QUALITY',
        summary:
          'Auditoria de qualidade: mensagem do fluxo training merece revisão (mensagem repetida).',
      }),
    ]);
    render(<ExceptionsQueue scope="ALERTS" />);
    const row = (await screen.findByText('Ana Souza')).closest('li') as HTMLElement;
    expect(row).toHaveTextContent('Auditoria de qualidade');
    expect(row).toHaveTextContent('mensagem de acompanhamento do treino merece revisão');
    expect(row.textContent).not.toMatch(/\btraining\b/);
  });

  it('avisa quando o caso é somente leitura para o papel', async () => {
    getExceptions.mockResolvedValue([item({ canResolve: false })]);
    render(<ExceptionsQueue scope="ALERTS" />);
    expect(await screen.findByText('Somente leitura para o seu papel.')).toBeVisible();
  });

  it('a Fila usa o painel próprio (um item por aluno), sem abas', async () => {
    getExceptions.mockResolvedValue([]);
    render(<ExceptionsQueue scope="QUEUE" />);
    expect(await screen.findByText('Fila em dia')).toBeVisible();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(getExceptions).toHaveBeenCalledWith(undefined, 'QUEUE', expect.anything());
  });

  it('Alertas mantém as abas e troca de aba pedindo outra situação', async () => {
    getExceptions.mockResolvedValue([]);
    render(<ExceptionsQueue scope="ALERTS" />);
    expect(await screen.findByText(/Nenhum alerta no seu domínio/)).toBeVisible();

    await userEvent.click(screen.getByRole('tab', { name: 'Resolvidos' }));

    await waitFor(() =>
      expect(getExceptions).toHaveBeenLastCalledWith('RESOLVED', 'ALERTS', expect.anything()),
    );
    expect(await screen.findByText(/Nenhum caso resolvido no seu domínio/)).toBeVisible();
  });
});
