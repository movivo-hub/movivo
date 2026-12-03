import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { ControlCenterCapability as Capability, systemOpsResponseSchema } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { CAPABILITIES_KEY } from '../../auth/capabilities.decorator';
import { CapabilitiesGuard } from '../../auth/capabilities.guard';
import { SystemOpsController } from './system-ops.controller';
import { sanitizeReason, SystemOpsService } from './system-ops.service';

vi.mock('bullmq', async (importOriginal) => {
  const actual = await importOriginal<typeof import('bullmq')>();
  return { ...actual, Job: { fromId: vi.fn() } };
});
import { Job } from 'bullmq';

const ACTOR = { userId: '22222222-2222-4222-8222-222222222222', role: 'ADMIN', jti: 'j' } as const;

function queue(name: string, counts: Partial<Record<string, number>> = {}, failed: unknown[] = []) {
  return {
    name,
    getJobCounts: vi.fn(async () => ({
      waiting: 0,
      active: 0,
      delayed: 0,
      failed: 0,
      completed: 0,
      ...counts,
    })),
    isPaused: vi.fn(async () => false),
    getFailed: vi.fn(async () => failed),
    getFailedCount: vi.fn(async () => counts.failed ?? 0),
    retryJobs: vi.fn(async () => undefined),
    pause: vi.fn(async () => undefined),
    resume: vi.fn(async () => undefined),
  };
}

function setup({
  executes = [] as unknown[][],
  queues = [queue('ai-response')],
  whatsapp = 'CONNECTED',
  aiKeys = { deepseek: 'k', anthropic: 'k', openai: undefined as string | undefined },
} = {}) {
  const pending = [...executes];
  const tx = { execute: vi.fn(async () => pending.shift() ?? []) };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const config = {
    healthCipher: { provider: 'VAULT' },
    payment: {
      provider: 'ASAAS',
      asaasApiKey: 'k',
      asaasApiUrl: 'https://sandbox.asaas.com/api/v3',
    },
    email: { apiKey: null, from: 'MOVIVO <oi@movivo.com.br>' },
    posthog: null,
    appEnv: 'local',
    llm: {
      deepseekApiKey: aiKeys.deepseek,
      anthropicApiKey: aiKeys.anthropic,
      openaiApiKey: aiKeys.openai,
    },
    audioTranscription: { groqApiKey: undefined },
  };
  const byName = new Map(queues.map((item) => [item.name, item]));
  const queueManager = {
    registeredNames: () => queues.map((item) => item.name),
    get: (name: string) => byName.get(name),
  };
  const controlCenter = {
    integration: vi.fn(async () => ({
      data: {
        whatsapp: {
          configured: true,
          instanceName: 'movivo',
          status: whatsapp,
          qrCodeBase64: null,
        },
      },
    })),
  };
  const audit = { append: vi.fn() };
  const service = new SystemOpsService(
    db as never,
    config as never,
    { ping: vi.fn(async () => ({ ok: true, latencyMs: 3 })) } as never,
    { ping: vi.fn(async () => ({ ok: true, latencyMs: 2 })) } as never,
    {
      encryptText: vi.fn(async (value: string) => `x${value}`),
      decryptText: vi.fn(async (value: string) => value.slice(1)),
    } as never,
    queueManager as never,
    controlCenter as never,
    audit as never,
  );
  return { service, audit, byName };
}

describe('sanitizeReason', () => {
  it('tira e-mail, CPF e telefone, mas não estraga UUID nem id técnico', () => {
    expect(
      sanitizeReason(
        'plan-updated_TRAINING_8ee4daec-03d4-4e42-bb5c-d37725939689_1794342430854 tel +55 11 91234-5678 cpf 123.456.789-01 a@b.com',
      ),
    ).toBe(
      'plan-updated_TRAINING_8ee4daec-03d4-4e42-bb5c-d37725939689_1794342430854 tel [número] cpf [cpf] [e-mail]',
    );
    expect(sanitizeReason(null)).toBe('Sem motivo registrado.');
    expect(sanitizeReason('x'.repeat(500))).toHaveLength(240);
  });
});

describe('SystemOpsService.overview', () => {
  it('mostra o gateway de IA fora do ar quando todas as chamadas foram recusadas', async () => {
    const failedJob = {
      id: '7',
      name: 'care-daily',
      failedReason: 'tier STANDARD indisponível para a@b.com',
      attemptsMade: 3,
      finishedOn: Date.parse('2026-11-30T12:00:00Z'),
    };
    const { service } = setup({
      queues: [
        queue('student-follow-up', { failed: 1 }, [failedJob]),
        queue('dead-letter', { waiting: 1 }),
      ],
      executes: [
        [],
        [{ pending: 2, oldest: new Date('2026-11-30T10:00:00Z'), stuck: 0 }],
        [
          {
            vendor: 'TODAS_AS_ROTAS',
            model: '-',
            error_code: 'VENDOR_AUTH',
            count: 79,
            last_at: new Date(),
          },
        ],
        [
          {
            calls: 79,
            failed: 79,
            completed: 0,
            last_error_code: 'VENDOR_AUTH',
            last_success: null,
          },
        ],
      ],
    });
    const response = systemOpsResponseSchema.parse(await service.overview());
    const { data } = response;
    const gateway = data.components.find((component) => component.key === 'ai-gateway');
    expect(gateway).toMatchObject({ state: 'DOWN' });
    expect(gateway?.detail).toMatch(/chave inválida ou sem saldo/);
    expect(data.overall).toBe('DOWN');
    expect(data.components.find((component) => component.key === 'ai-openai')?.state).toBe(
      'NOT_CONFIGURED',
    );
    expect(data.components.find((component) => component.key === 'queues')?.state).toBe('DEGRADED');
    expect(data.failedJobs[0]).toMatchObject({
      queue: 'student-follow-up',
      reason: 'tier STANDARD indisponível para [e-mail]',
      attempts: 3,
    });
    expect(data.outbox.pending).toBe(2);
  });

  it('WhatsApp desconectado aparece fora do ar com a orientação', async () => {
    const { service } = setup({ whatsapp: 'DISCONNECTED' });
    const { data } = await service.overview();
    expect(data.components.find((component) => component.key === 'whatsapp')).toMatchObject({
      state: 'DOWN',
      detail: expect.stringMatching(/QR Code/),
    });
  });
});

describe('ações de fila', () => {
  it('reprocessa só job que falhou e audita', async () => {
    const job = { isFailed: vi.fn(async () => true), retry: vi.fn(async () => undefined) };
    vi.mocked(Job.fromId).mockResolvedValueOnce(job as never);
    const { service, audit } = setup();
    await service.retryJob(ACTOR, 'ai-response', '7');
    expect(job.retry).toHaveBeenCalledWith('failed');
    expect(audit.append).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ action: 'system.queue.job.retry' }),
    );
  });

  it('não reprocessa job que não falhou', async () => {
    vi.mocked(Job.fromId).mockResolvedValueOnce({ isFailed: vi.fn(async () => false) } as never);
    const { service } = setup();
    await expect(service.retryJob(ACTOR, 'ai-response', '7')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('fila desconhecida é recusada', async () => {
    const { service } = setup();
    await expect(service.setPaused(ACTOR, 'nao-existe', true)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('reprocessar todas exige falhas; pausar chama a fila', async () => {
    const { service, byName } = setup({ queues: [queue('ai-response', { failed: 3 })] });
    await service.retryAllFailed(ACTOR, 'ai-response');
    expect(byName.get('ai-response')?.retryJobs).toHaveBeenCalled();
    await service.setPaused(ACTOR, 'ai-response', true);
    expect(byName.get('ai-response')?.pause).toHaveBeenCalled();
    const empty = setup();
    await expect(empty.service.retryAllFailed(ACTOR, 'ai-response')).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });
});

describe('RBAC de Sistema', () => {
  const capabilities = (method: 'overview' | 'retryJob' | 'pause') =>
    Reflect.getMetadata(
      CAPABILITIES_KEY,
      SystemOpsController.prototype[method] as (...args: never[]) => unknown,
    ) as string[];

  it('ler exige SYSTEM_READ; mexer em fila exige SYSTEM_OPERATE', () => {
    expect(capabilities('overview')).toEqual([Capability.SYSTEM_READ]);
    expect(capabilities('retryJob')).toEqual([Capability.SYSTEM_READ, Capability.SYSTEM_OPERATE]);
    expect(capabilities('pause')).toEqual([Capability.SYSTEM_READ, Capability.SYSTEM_OPERATE]);
  });

  it('MARKETING não acessa', () => {
    const guard = new CapabilitiesGuard({
      getAllAndOverride: () => capabilities('overview'),
    } as never);
    expect(() =>
      guard.canActivate({
        getHandler: () => undefined,
        getClass: () => undefined,
        switchToHttp: () => ({ getRequest: () => ({ user: { role: 'MARKETING' } }) }),
      } as never),
    ).toThrow(ForbiddenException);
  });
});
