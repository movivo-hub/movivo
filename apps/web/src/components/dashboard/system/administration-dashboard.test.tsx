import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StaffListResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ControlCenterApiError } from '@/lib/control-center-api';
import type * as StepUpModule from '@/lib/step-up';

const api = vi.hoisted(() => ({
  getStaff: vi.fn(),
  inviteStaff: vi.fn(),
  staffAction: vi.fn(),
  changeStaffRole: vi.fn(),
}));
vi.mock('@/lib/system-api', () => api);
const stepUp = vi.hoisted(() => ({ confirmIdentity: vi.fn() }));
vi.mock('@/lib/step-up', async (importOriginal) => ({
  ...(await importOriginal<typeof StepUpModule>()),
  confirmIdentity: stepUp.confirmIdentity,
}));

import { AdministrationDashboard } from './administration-dashboard';

const SELF = '11111111-1111-4111-8111-111111111111';
const ANA = '22222222-2222-4222-8222-222222222222';
const BIA = '33333333-3333-4333-8333-333333333333';

const staff: StaffListResponse = {
  data: {
    emailConfigured: false,
    members: [
      {
        id: SELF,
        name: 'Rodrigo',
        email: 'rodrigo@movivo.test',
        role: 'ADMIN',
        status: 'ACTIVE',
        mfaEnabled: true,
        activeSessions: 1,
        lastSeenAt: '2026-11-30T14:00:00.000Z',
        createdAt: '2026-07-22T00:00:00.000Z',
        isSelf: true,
      },
      {
        id: ANA,
        name: 'Ana',
        email: 'ana@movivo.test',
        role: 'MARKETING',
        status: 'ACTIVE',
        mfaEnabled: false,
        activeSessions: 2,
        lastSeenAt: null,
        createdAt: '2026-10-01T00:00:00.000Z',
        isSelf: false,
      },
      {
        id: BIA,
        name: 'Bia',
        email: 'bia@movivo.test',
        role: 'FINANCE',
        status: 'INVITED',
        mfaEnabled: false,
        activeSessions: 0,
        lastSeenAt: null,
        createdAt: '2026-11-29T00:00:00.000Z',
        isSelf: false,
      },
    ],
  },
  meta: { generatedAt: '2026-11-30T15:00:00.000Z', timezone: 'America/Sao_Paulo', dataQuality: [] },
};

beforeEach(() => {
  for (const fn of Object.values(api)) fn.mockReset();
  stepUp.confirmIdentity.mockReset();
  api.getStaff.mockResolvedValue(staff);
});

describe('Administração', () => {
  it('resume a equipe e não oferece ações sobre a própria conta', async () => {
    render(<AdministrationDashboard />);
    const kpis = await screen.findByRole('region', { name: 'Resumo da equipe' });
    expect(kpis).toHaveTextContent(/Pessoas ativas\s*2/);
    expect(kpis).toHaveTextContent(/Convites pendentes\s*1/);
    expect(screen.queryByRole('button', { name: /rodrigo@movivo\.test/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Desativar ana@movivo.test' })).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Reenviar convite para bia@movivo.test' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/E-mail não configurado/)).toBeInTheDocument();
  });

  it('desativar pede reconfirmação e repete a ação depois', async () => {
    const user = userEvent.setup();
    api.staffAction
      .mockRejectedValueOnce(new ControlCenterApiError(403, 'Reconfirme.', 'STEP_UP_REQUIRED'))
      .mockResolvedValueOnce({ data: { message: 'Conta desativada.' }, meta: staff.meta });
    stepUp.confirmIdentity.mockResolvedValue(null);
    render(<AdministrationDashboard />);

    await user.click(await screen.findByRole('button', { name: 'Desativar ana@movivo.test' }));
    await user.click(screen.getByRole('button', { name: 'Desativar' }));

    const dialog = await screen.findByRole('dialog', { name: 'Confirme que é você' });
    await user.type(within(dialog).getByLabelText('Senha'), 'x');
    await user.type(within(dialog).getByLabelText('Código do autenticador'), '123456');
    await user.click(within(dialog).getByRole('button', { name: 'Confirmar' }));

    await waitFor(() => expect(api.staffAction).toHaveBeenCalledTimes(2));
    expect(api.staffAction).toHaveBeenLastCalledWith(ANA, 'deactivate');
    expect(await screen.findByText('Conta desativada.')).toBeInTheDocument();
  });

  it('convite sem e-mail mostra o link uma vez para copiar', async () => {
    const user = userEvent.setup();
    api.inviteStaff.mockResolvedValue({
      data: { message: 'Convite criado.', inviteLink: 'https://movivo.test/convite/abc' },
      meta: staff.meta,
    });
    render(<AdministrationDashboard />);

    await user.click(await screen.findByRole('button', { name: 'Convidar pessoa' }));
    const dialog = await screen.findByRole('dialog', { name: 'Convidar pessoa' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Caio');
    await user.type(within(dialog).getByLabelText('E-mail'), 'caio@movivo.test');
    await user.type(within(dialog).getByLabelText('Telefone'), '11912345678');
    await user.click(within(dialog).getByRole('button', { name: 'Convidar' }));

    await waitFor(() =>
      expect(api.inviteStaff).toHaveBeenCalledWith({
        name: 'Caio',
        email: 'caio@movivo.test',
        phone: '5511912345678',
        role: 'MARKETING',
      }),
    );
    expect(await screen.findByText('https://movivo.test/convite/abc')).toBeInTheDocument();
  });
});
