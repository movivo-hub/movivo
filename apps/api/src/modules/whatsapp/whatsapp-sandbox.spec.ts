import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { EvolutionHttpTransport } from './evolution-transport';
import { WhatsappSandbox } from './whatsapp-sandbox';
import { WhatsappSandboxController } from './whatsapp-sandbox.controller';

const logger = {
  setContext: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  debug: vi.fn(),
};

function memoryRedis() {
  const store = new Map<string, string>();
  return {
    store,
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
  };
}

const keys = { global: (...s: string[]) => ['movivo', ...s].join(':') };

function sandboxOf(redis = memoryRedis()) {
  return new WhatsappSandbox('5511900000', redis as never, keys as never);
}

afterEach(() => vi.restoreAllMocks());

describe('sandbox do WhatsApp · transporte', () => {
  it('número de teste nunca chega à EvolutionAPI (texto, PDF e digitando)', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const transport = new EvolutionHttpTransport(
      'http://evolution:8080',
      'chave',
      logger as never,
      undefined,
      undefined,
      sandboxOf(),
    );
    await transport.send({ to: '+5511900000001', text: 'oi' });
    await transport.sendDocumentFile('+5511900000001', 'JVBERi0=', 'Seu protocolo', 'a.pdf');
    await transport.sendTyping('+5511900000001');
    expect(await transport.fetchProfilePictureUrl('+5511900000001')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('número fora do prefixo segue o caminho normal', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(JSON.stringify([]), { status: 200 }));
    const transport = new EvolutionHttpTransport(
      'http://evolution:8080',
      'chave',
      logger as never,
      undefined,
      undefined,
      sandboxOf(),
    );
    await transport.send({ to: '+5511988887777', text: 'oi' });
    expect(fetchSpy).toHaveBeenCalled();
  });

  it('a mídia de uma mensagem do sandbox vem do Redis, não da EvolutionAPI', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const sandbox = sandboxOf();
    await sandbox.storeMedia('SANDBOX-1', { base64: 'AAAA', mimetype: 'image/jpeg' });
    const transport = new EvolutionHttpTransport(
      'http://evolution:8080',
      'chave',
      logger as never,
      undefined,
      undefined,
      sandbox,
    );
    await expect(
      transport.downloadMedia('inst', JSON.stringify({ id: 'SANDBOX-1' })),
    ).resolves.toEqual({ base64: 'AAAA', mimetype: 'image/jpeg' });
    await expect(
      transport.downloadMedia('inst', JSON.stringify({ id: 'SANDBOX-2' })),
    ).rejects.toThrow(/sandbox/);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('sandbox do WhatsApp · injeção de mensagens', () => {
  const config = { evolution: { webhookToken: 'segredo-do-webhook' } };
  const evolution = { currentInstanceName: vi.fn(async () => 'movivo-desenvolvimento') };

  it('sem sandbox a rota não existe', async () => {
    const inbound = { ingest: vi.fn() };
    const controller = new WhatsappSandboxController(
      config as never,
      inbound as never,
      evolution as never,
      null,
    );
    await expect(
      controller.receive({ phone: '+5511900000001', text: 'oi' }, 'segredo-do-webhook'),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(inbound.ingest).not.toHaveBeenCalled();
  });

  it('recusa token errado e número fora do sandbox', async () => {
    const inbound = { ingest: vi.fn() };
    const controller = new WhatsappSandboxController(
      config as never,
      inbound as never,
      evolution as never,
      sandboxOf(),
    );
    await expect(
      controller.receive({ phone: '+5511900000001', text: 'oi' }, 'outro'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      controller.receive({ phone: '+5511988887777', text: 'oi' }, 'segredo-do-webhook'),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(inbound.ingest).not.toHaveBeenCalled();
  });

  it('entrega pelo mesmo caminho do webhook, com a mídia guardada para o download', async () => {
    const redis = memoryRedis();
    const inbound = { ingest: vi.fn() };
    const controller = new WhatsappSandboxController(
      config as never,
      inbound as never,
      evolution as never,
      sandboxOf(redis),
    );
    const { messageId } = await controller.receive(
      {
        phone: '+5511900000001',
        pushName: 'Ana',
        image: { base64: 'AAAAAAAAAAAAAAAAAAAA', mimetype: 'image/jpeg', caption: 'almoço' },
      },
      'segredo-do-webhook',
    );
    expect(messageId).toMatch(/^SANDBOX-/);
    const delivery = inbound.ingest.mock.calls[0]?.[0];
    expect(delivery).toMatchObject({
      provider: 'EVOLUTION',
      headers: { 'x-movivo-webhook-token': 'segredo-do-webhook' },
      body: {
        event: 'messages.upsert',
        instance: 'movivo-desenvolvimento',
        data: {
          key: { remoteJid: '5511900000001@s.whatsapp.net', fromMe: false, id: messageId },
          pushName: 'Ana',
          message: { imageMessage: { mimetype: 'image/jpeg', caption: 'almoço' } },
        },
      },
    });
    expect([...redis.store.values()][0]).toContain('AAAAAAAAAAAAAAAAAAAA');
  });
});
