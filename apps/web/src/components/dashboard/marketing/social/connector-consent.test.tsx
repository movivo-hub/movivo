import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ControlCenterApiError } from '@/lib/control-center-api';

const api = vi.hoisted(() => ({ getConsentRequest: vi.fn(), decideConsent: vi.fn() }));
vi.mock('@/lib/idea-assistant-api', () => api);
const stepUp = vi.hoisted(() => ({ confirmIdentity: vi.fn() }));
vi.mock('@/lib/step-up', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  confirmIdentity: stepUp.confirmIdentity,
}));

import { ConnectorConsent } from './connector-consent';

const meta = {
  generatedAt: '2026-11-30T15:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};
const REQUEST = 'r'.repeat(43);
const assign = vi.fn();

beforeEach(() => {
  api.getConsentRequest.mockReset().mockResolvedValue({
    data: {
      clientName: 'Claude',
      redirectHost: 'claude.ai',
      scope: 'marketing',
      expiresAt: meta.generatedAt,
    },
    meta,
  });
  api.decideConsent.mockReset();
  stepUp.confirmIdentity.mockReset().mockResolvedValue(null);
  assign.mockReset();
  Object.defineProperty(window, 'location', {
    value: { ...window.location, assign },
    writable: true,
  });
});

describe('Autorizar conector', () => {
  it('mostra o app, o que pode e o que não pode', async () => {
    render(<ConnectorConsent request={REQUEST} />);
    expect(await screen.findByText('Claude quer acessar o marketing da MOVIVO')).toBeVisible();
    expect(screen.getByText(/Ver alunos, conversas, dados de saúde/)).toBeVisible();
  });

  it('aprovar pede reconfirmação e volta ao app com o código', async () => {
    const user = userEvent.setup();
    api.decideConsent
      .mockRejectedValueOnce(new ControlCenterApiError(403, 'Reconfirme.', 'STEP_UP_REQUIRED'))
      .mockResolvedValueOnce({
        data: { redirectUrl: 'https://claude.ai/api/mcp/auth_callback?code=abc' },
        meta,
      });
    render(<ConnectorConsent request={REQUEST} />);
    await user.click(await screen.findByRole('button', { name: 'Aprovar conexão' }));
    const dialog = await screen.findByRole('dialog', { name: 'Confirme que é você' });
    await user.type(await screen.findByLabelText('Senha'), 'x');
    await user.type(screen.getByLabelText('Código do autenticador'), '123456');
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    void dialog;
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://claude.ai/api/mcp/auth_callback?code=abc'),
    );
    expect(api.decideConsent).toHaveBeenLastCalledWith(REQUEST, true);
  });

  it('recusar volta ao app sem pedir senha', async () => {
    const user = userEvent.setup();
    api.decideConsent.mockResolvedValue({
      data: { redirectUrl: 'https://claude.ai/cb?error=access_denied' },
      meta,
    });
    render(<ConnectorConsent request={REQUEST} />);
    await user.click(await screen.findByRole('button', { name: 'Recusar' }));
    await waitFor(() =>
      expect(assign).toHaveBeenCalledWith('https://claude.ai/cb?error=access_denied'),
    );
    expect(stepUp.confirmIdentity).not.toHaveBeenCalled();
  });
});
