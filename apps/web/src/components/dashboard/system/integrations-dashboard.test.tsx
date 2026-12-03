import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ControlCenterIntegrationResponse } from '@movivo/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type * as ControlCenterApi from '@/lib/control-center-api';

const meta = {
  generatedAt: '2026-11-30T15:00:00.000Z',
  timezone: 'America/Sao_Paulo' as const,
  dataQuality: [],
};

const cc = vi.hoisted(() => ({ getIntegration: vi.fn(), createWhatsappInstance: vi.fn() }));
vi.mock('@/lib/control-center-api', async (importOriginal) => ({
  ...(await importOriginal<typeof ControlCenterApi>()),
  ...cc,
}));
const sys = vi.hoisted(() => ({
  getSystemSecrets: vi.fn(),
  logoutWhatsapp: vi.fn(),
  setSecret: vi.fn(),
  testSecret: vi.fn(),
}));
vi.mock('@/lib/system-api', () => sys);

import { IntegrationsDashboard } from './integrations-dashboard';

function integration(
  status: ControlCenterIntegrationResponse['data']['whatsapp']['status'],
  updateAvailable = true,
): ControlCenterIntegrationResponse {
  return {
    data: {
      whatsapp: {
        configured: true,
        instanceName: 'movivo',
        status,
        qrCodeBase64: null,
        server: {
          version: '2.3.7',
          whatsappWebVersion: '2.3000.1056579433',
          latestVersion: updateAvailable ? '2.3.8' : '2.3.7',
          latestPublishedAt: '2026-11-23T16:52:16Z',
          updateAvailable,
        },
      },
    },
    meta,
  };
}

beforeEach(() => {
  for (const fn of [...Object.values(cc), ...Object.values(sys)]) fn.mockReset();
  sys.getSystemSecrets.mockResolvedValue({
    data: { entries: [], serverManaged: [], canWrite: true },
    meta,
  });
  cc.getIntegration.mockResolvedValue(integration('CONNECTED'));
});

describe('WhatsApp em Integrações & Chaves', () => {
  it('mostra a versão da Evolution e avisa da atualização', async () => {
    render(<IntegrationsDashboard />);
    expect(await screen.findByText('2.3.7')).toBeVisible();
    expect(screen.getByText('2.3.8')).toBeVisible();
    expect(screen.getByText(/Há uma versão nova da Evolution/)).toBeVisible();
  });

  it('desconectar pede confirmação e chama a API', async () => {
    const user = userEvent.setup();
    sys.logoutWhatsapp.mockResolvedValue(integration('DISCONNECTED'));
    render(<IntegrationsDashboard />);
    await user.click(await screen.findByRole('button', { name: /Desconectar/ }));
    expect(sys.logoutWhatsapp).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Desconectar o WhatsApp?' });
    await user.click(within(dialog).getByRole('button', { name: 'Desconectar' }));
    await waitFor(() => expect(sys.logoutWhatsapp).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Desconectado')).toBeVisible();
  });

  it('desconectado não mostra o botão de desconectar', async () => {
    cc.getIntegration.mockResolvedValue(integration('DISCONNECTED', false));
    render(<IntegrationsDashboard />);
    expect(await screen.findByText('Evolution na versão estável mais recente.')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Desconectar/ })).toBeNull();
  });
});

describe('chaves de IA', () => {
  it('só a bolinha verde quando ativa e testada; sem "Do servidor" nem "voltar para a do servidor"', async () => {
    sys.getSystemSecrets.mockResolvedValue({
      data: {
        entries: [
          {
            key: 'GEMINI_API_KEY',
            configured: true,
            source: 'PANEL',
            value: null,
            updatedAt: meta.generatedAt,
            updatedByName: 'Rodrigo',
            lastTest: { ok: true, message: 'Chave válida.', at: meta.generatedAt },
          },
          {
            key: 'DEEPSEEK_API_KEY',
            configured: true,
            source: 'SERVER',
            value: null,
            updatedAt: null,
            updatedByName: null,
            lastTest: null,
          },
        ],
        serverManaged: [],
        canWrite: true,
      },
      meta,
    });
    render(<IntegrationsDashboard />);
    expect(await screen.findByText('Ativa e testada')).toBeInTheDocument();
    expect(screen.getAllByText('Ativa e testada')).toHaveLength(1);
    expect(screen.queryByText('Do servidor')).toBeNull();
    expect(screen.queryByText('Teste ok')).toBeNull();
    expect(screen.queryByRole('button', { name: /para a do servidor/ })).toBeNull();
    expect(
      screen.getByText('Assistente de ideias e sugestões do calendário editorial.'),
    ).toBeVisible();
  });
});

describe('todos os grupos de chaves', () => {
  it('só a bolinha verde quando funciona; falha e ausência continuam escritas', async () => {
    sys.getSystemSecrets.mockResolvedValue({
      data: {
        entries: [
          {
            key: 'ASAAS_API_KEY',
            configured: true,
            source: 'SERVER',
            value: null,
            updatedAt: null,
            updatedByName: null,
            lastTest: { ok: true, message: 'Conta acessível.', at: meta.generatedAt },
          },
          {
            key: 'RESEND_API_KEY',
            configured: true,
            source: 'PANEL',
            value: null,
            updatedAt: meta.generatedAt,
            updatedByName: 'Rodrigo',
            lastTest: { ok: false, message: 'Chave recusada.', at: meta.generatedAt },
          },
        ],
        serverManaged: [
          { label: 'Banco de dados', configured: true },
          { label: 'Cofre (Vault)', configured: false },
        ],
        canWrite: true,
      },
      meta,
    });
    render(<IntegrationsDashboard />);
    expect(await screen.findAllByText('Ativa e testada')).toHaveLength(1);
    expect(screen.getByText(/Chave recusada\./)).toBeVisible();
    for (const removed of ['Do servidor', 'Teste ok', 'Teste falhou', 'Definida pelo painel']) {
      expect(screen.queryByText(removed)).toBeNull();
    }
    expect(screen.getByText('Configurado')).toHaveClass('sr-only');
    expect(screen.getByText('Ausente')).toBeVisible();
    expect(screen.queryByRole('button', { name: /para a do servidor/ })).toBeNull();
  });
});
