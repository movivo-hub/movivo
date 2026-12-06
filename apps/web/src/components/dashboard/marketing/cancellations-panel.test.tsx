import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const { getCancellations } = vi.hoisted(() => ({ getCancellations: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  getCancellations,
}));

import { CancellationsPanel } from './cancellations-panel';

const META = {
  generatedAt: '2026-12-04T12:00:00.000Z',
  timezone: 'America/Sao_Paulo',
  dataQuality: [],
};

function response(data: object) {
  return {
    data: {
      periodDays: 30,
      cancellations: 0,
      answered: 0,
      contactOk: 0,
      reasons: [],
      contacts: [],
      ...data,
    },
    meta: META,
  };
}

beforeEach(() => getCancellations.mockReset());

describe('CancellationsPanel', () => {
  it('sem cancelamentos não calcula porcentagem e avisa que ninguém autorizou contato', async () => {
    getCancellations.mockResolvedValue(response({}));
    render(<CancellationsPanel />);

    const list = await screen.findByRole('region', { name: 'Lista de reconquista' });
    expect(within(list).getByText(/Ninguém autorizou o contato nos últimos/)).toBeVisible();
    const reasons = screen.getByRole('region', { name: 'Por que as pessoas cancelam' });
    expect(within(reasons).queryByText(/dos cancelamentos/)).not.toBeInTheDocument();
  });

  it('contato sem detalhe nem plano, sem link para o aluno', async () => {
    getCancellations.mockResolvedValue(
      response({
        cancellations: 1,
        answered: 1,
        contactOk: 1,
        reasons: [{ reason: 'OTHER', label: 'Outro motivo', count: 1 }],
        contacts: [
          {
            userId: '77777777-7777-4777-8777-777777777777',
            name: 'Bruna Lima',
            reason: 'OTHER',
            label: 'Outro motivo',
            details: '',
            plan: null,
            canceledAt: '2026-12-01T15:00:00.000Z',
          },
        ],
      }),
    );
    render(<CancellationsPanel />);

    const table = await screen.findByRole('table');
    const row = within(table).getAllByRole('row')[1] as HTMLElement;
    expect(row).toHaveTextContent('Não detalhou.');
    expect(row).toHaveTextContent('Sem plano');
    expect(within(row).queryByRole('link')).not.toBeInTheDocument();
  });

  it.each([0, 1])('falha ao carregar permite tentar de novo pelo quadro %i', async (index) => {
    getCancellations
      .mockRejectedValueOnce(new Error('fora do ar'))
      .mockResolvedValueOnce(response({}));
    render(<CancellationsPanel />);

    const retries = await screen.findAllByRole('button', { name: /Tentar novamente/ });
    expect(retries).toHaveLength(2);
    await userEvent.click(retries[index] as HTMLElement);
    expect(await screen.findByText(/Ninguém autorizou o contato nos últimos/)).toBeVisible();
    expect(getCancellations).toHaveBeenCalledTimes(2);
  });
});
