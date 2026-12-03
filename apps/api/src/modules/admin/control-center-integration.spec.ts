import { describe, expect, it, vi } from 'vitest';

import type { DatabaseHealthService } from '../../core/database';
import type { TenantDatabase } from '../../core/database/tenant-database.service';
import type { RedisHealthService } from '../../core/redis';
import type { AuditService } from './audit.service';
import { CAPABILITIES_KEY } from '../auth/capabilities.decorator';
import { STEP_UP_KEY } from '../auth/step-up.guard';
import { ControlCenterController } from './control-center.controller';
import { compareVersions, ControlCenterService } from './control-center.service';
import type { EvolutionTransport } from '../whatsapp/evolution-transport';

const { latestEvolutionRelease } = vi.hoisted(() => ({
  latestEvolutionRelease: vi.fn(
    async () => null as { version: string; publishedAt: string | null } | null,
  ),
}));
vi.mock('../whatsapp/evolution-transport', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../whatsapp/evolution-transport')>()),
  latestEvolutionRelease,
}));

function build(evolution: Partial<EvolutionTransport>) {
  const withDefaults = {
    ensureWebhookConfigured: vi.fn(async () => undefined),
    serverInfo: vi.fn(async () => ({ version: null, whatsappWebVersion: null })),
    ...evolution,
  };
  const append = vi.fn();
  const db = {
    runAsSystem: vi.fn((cb: (tx: unknown) => unknown) => cb({})),
  } as unknown as TenantDatabase;
  const service = new ControlCenterService(
    db,
    {} as unknown as DatabaseHealthService,
    {} as unknown as RedisHealthService,
    { append } as unknown as AuditService,
    withDefaults as EvolutionTransport,
  );
  return Object.assign(service, { append });
}

describe('ControlCenterService.integration', () => {
  it('sem credencial: NOT_CONFIGURED, sem chamar a EvolutionAPI', async () => {
    const connectionState = vi.fn();
    const service = build({ hasCredentials: () => false, connectionState });
    const res = await service.integration();
    expect(res.data.whatsapp).toMatchObject({
      configured: false,
      instanceName: null,
      status: 'NOT_CONFIGURED',
      qrCodeBase64: null,
    });
    expect(connectionState).not.toHaveBeenCalled();
  });

  it('com credencial mas nenhuma instância criada: NOT_CONFIGURED, configured=true', async () => {
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue(null),
    });
    const res = await service.integration();
    expect(res.data.whatsapp).toMatchObject({
      configured: true,
      instanceName: null,
      status: 'NOT_CONFIGURED',
      qrCodeBase64: null,
    });
  });

  it('com instância existente: consulta o estado real de conexão', async () => {
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTED'),
    });
    const res = await service.integration();
    expect(res.data.whatsapp).toMatchObject({
      configured: true,
      instanceName: 'minha-empresa',
      status: 'CONNECTED',
      qrCodeBase64: null,
    });
  });

  it('falha ao consultar a EvolutionAPI: DISCONNECTED, nunca lança pro chamador', async () => {
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockRejectedValue(new Error('timeout')),
    });
    const res = await service.integration();
    expect(res.data.whatsapp.status).toBe('DISCONNECTED');
  });

  it('CONNECTING: busca o QR atual a cada consulta (bug corrigido 2026-08-18 — sem isso o painel ficava preso sem QR)', async () => {
    const fetchQrCode = vi.fn().mockResolvedValue('data:image/png;base64,live-qr');
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTING'),
      fetchQrCode,
    });
    const res = await service.integration();
    expect(fetchQrCode).toHaveBeenCalledWith('minha-empresa');
    expect(res.data.whatsapp.qrCodeBase64).toBe('data:image/png;base64,live-qr');
  });

  it('CONNECTED: não busca QR (não precisa mais)', async () => {
    const fetchQrCode = vi.fn();
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTED'),
      fetchQrCode,
    });
    await service.integration();
    expect(fetchQrCode).not.toHaveBeenCalled();
  });

  it('CONNECTED: reafirma o webhook de ENTRADA (US-3.1-EVO)', async () => {
    const ensureWebhookConfigured = vi.fn(async () => undefined);
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTED'),
      ensureWebhookConfigured,
    });
    await service.integration();
    expect(ensureWebhookConfigured).toHaveBeenCalledWith('minha-empresa');
  });

  it('CONNECTING: NÃO reafirma o webhook (só depois que a conta conecta de fato)', async () => {
    const ensureWebhookConfigured = vi.fn(async () => undefined);
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTING'),
      fetchQrCode: vi.fn().mockResolvedValue(null),
      ensureWebhookConfigured,
    });
    await service.integration();
    expect(ensureWebhookConfigured).not.toHaveBeenCalled();
  });

  it('CONNECTING mas fetchQrCode falha: qrCodeBase64 null, nunca lança pro chamador', async () => {
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('minha-empresa'),
      connectionState: vi.fn().mockResolvedValue('CONNECTING'),
      fetchQrCode: vi.fn().mockRejectedValue(new Error('timeout')),
    });
    const res = await service.integration();
    expect(res.data.whatsapp.qrCodeBase64).toBeNull();
  });
});

describe('ControlCenterService.createWhatsappInstance', () => {
  it('rejeita nome de instância fora do contrato (BadRequestException)', async () => {
    const service = build({});
    await expect(service.createWhatsappInstance({ instanceName: 'AB' })).rejects.toThrow();
    await expect(
      service.createWhatsappInstance({ instanceName: 'Nome Com Espaço' }),
    ).rejects.toThrow();
  });

  it('cria a instância e devolve o QR code', async () => {
    const createInstance = vi
      .fn()
      .mockResolvedValue({ status: 'CONNECTING', qrCodeBase64: 'data:image/png;base64,abc' });
    const service = build({ createInstance });
    const result = await service.createWhatsappInstance({ instanceName: 'minha-empresa' });
    expect(createInstance).toHaveBeenCalledWith('minha-empresa');
    expect(result.data.whatsapp).toMatchObject({
      configured: true,
      instanceName: 'minha-empresa',
      status: 'CONNECTING',
      qrCodeBase64: 'data:image/png;base64,abc',
    });
  });
});

describe('versão da Evolution e desconectar', () => {
  it('mostra a versão no ar e avisa quando há estável mais nova', async () => {
    latestEvolutionRelease.mockResolvedValueOnce({
      version: '2.3.8',
      publishedAt: '2026-11-23T16:52:16Z',
    });
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('movivo'),
      connectionState: vi.fn().mockResolvedValue('CONNECTED'),
      serverInfo: vi.fn(async () => ({ version: '2.3.7', whatsappWebVersion: '2.3000.1' })),
    });
    const res = await service.integration();
    expect(res.data.whatsapp.server).toEqual({
      version: '2.3.7',
      whatsappWebVersion: '2.3000.1',
      latestVersion: '2.3.8',
      latestPublishedAt: '2026-11-23T16:52:16Z',
      updateAvailable: true,
    });
  });

  it('compara versões: rc é anterior à final', () => {
    expect(compareVersions('2.3.8', '2.3.7')).toBeGreaterThan(0);
    expect(compareVersions('2.4.0-rc2', '2.4.0')).toBeLessThan(0);
    expect(compareVersions('v2.3.7', '2.3.7')).toBe(0);
    expect(compareVersions('2.10.0', '2.9.9')).toBeGreaterThan(0);
  });

  it('desconectar chama o logout da instância e audita', async () => {
    const logout = vi.fn(async () => undefined);
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue('movivo'),
      connectionState: vi.fn().mockResolvedValue('DISCONNECTED'),
      logout,
    });
    const res = await service.logoutWhatsapp({
      userId: '11111111-1111-4111-8111-111111111111',
      role: 'ADMIN',
      jti: 'j',
    } as never);
    expect(logout).toHaveBeenCalledWith('movivo');
    expect(service.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'whatsapp.instance.logout' }),
    );
    expect(res.data.whatsapp.status).toBe('DISCONNECTED');
  });

  it('sem instância, recusa desconectar', async () => {
    const service = build({
      hasCredentials: () => true,
      currentInstanceName: vi.fn().mockResolvedValue(null),
    });
    await expect(service.logoutWhatsapp({ userId: 'x' } as never)).rejects.toThrow(
      /Nenhuma instância/,
    );
  });
});

describe('RBAC do desconectar', () => {
  it('exige SYSTEM_OPERATE e reconfirmação', () => {
    const handler = ControlCenterController.prototype.logoutWhatsapp as (...a: never[]) => unknown;
    expect(Reflect.getMetadata(STEP_UP_KEY, handler)).toBe(true);
    expect(Reflect.getMetadata(CAPABILITIES_KEY, handler)).toEqual([
      'control_center.system.operate',
    ]);
  });
});
