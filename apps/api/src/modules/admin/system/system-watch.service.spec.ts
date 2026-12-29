import { describe, expect, it, vi } from 'vitest';

import { RedisKeyBuilder } from '../../../core/redis/redis-key.util';
import { SystemWatchService } from './system-watch.service';

const NOON = Date.parse('2026-12-28T15:00:00Z');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

interface World {
  vendors?: { vendor: string; failures: number; refused: boolean }[];
  lost?: { queue: string; at: number }[];
  whatsapp?: string | null | Error;
  credentials?: boolean;
  emailOk?: boolean;
  admins?: string[];
  appEnv?: string;
}

function setup(world: World = {}) {
  const memory = new Map<string, string>();
  const enqueue = vi.fn(async (_queue: string, _name: string, _job: { text: string }) => 'id');
  const upsertJobScheduler = vi.fn(async () => undefined);
  const processors: Array<() => Promise<unknown>> = [];
  const send = vi.fn(async (_mail: { to: string; subject: string; text: string }) =>
    world.emailOk === false ? { ok: false, error: 'fora' } : { ok: true, providerMessageId: null },
  );
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const service = new SystemWatchService(
    { create: (_queue: string, run: () => Promise<unknown>) => processors.push(run) } as never,
    {
      enqueue,
      get: () => ({ upsertJobScheduler }),
      deadLetterQueue: () => ({
        getJobs: async () =>
          (world.lost ?? []).map(({ queue, at }) => ({ timestamp: at, data: { queue } })),
      }),
    } as never,
    {
      runAsSystem: (work: (tx: unknown) => unknown) =>
        work({
          execute: async () => world.vendors ?? [],
          select: () => ({
            from: () => ({
              where: async () => (world.admins ?? ['a@x.invalid']).map((email) => ({ email })),
            }),
          }),
        }),
    } as never,
    {
      get: async (key: string) => memory.get(key) ?? null,
      set: async (key: string, value: string) => void memory.set(key, value),
    } as never,
    new RedisKeyBuilder('movivo'),
    {
      hasCredentials: () => world.credentials ?? true,
      currentInstanceName: async () => (world.whatsapp === null ? null : 'movivo'),
      connectionState: async () => {
        if (world.whatsapp instanceof Error) throw world.whatsapp;
        return world.whatsapp ?? 'CONNECTED';
      },
    } as never,
    { send } as never,
    { appEnv: world.appEnv ?? 'production' } as never,
    logger as never,
  );
  const texts = () => enqueue.mock.calls.map(([, , job]) => job.text);
  return { service, world, texts, send, logger, processors, upsertJobScheduler };
}

describe('vigia do sistema', () => {
  it('tudo de pé: nenhum aviso', async () => {
    const { service, texts, send } = setup();
    expect(await service.check(NOON)).toEqual({ status: 'CHECKED', problems: 0, alerts: 0 });
    expect(texts()).toEqual([]);
    expect(send).not.toHaveBeenCalled();
  });

  it('fornecedor sem saldo avisa na hora, uma vez por dia enquanto durar', async () => {
    const { service, texts } = setup({
      vendors: [{ vendor: 'DEEPSEEK', failures: 1, refused: true }],
    });
    expect(await service.check(NOON)).toMatchObject({ alerts: 1 });
    expect(await service.check(NOON + 6 * HOUR)).toMatchObject({ problems: 1, alerts: 0 });
    expect(await service.check(NOON + 24 * HOUR)).toMatchObject({ alerts: 1 });
    expect(texts()[0]).toBe(
      'Aviso do sistema MOVIVO\nDeepSeek está recusando as chamadas de IA: saldo esgotado ou chave inválida. Enquanto isso, as respostas saem pelo próximo fornecedor da lista, que pode custar mais. Confira o saldo e teste a chave em Sistema > Integrações & Chaves.',
    );
  });

  it('resolvido e quebrado de novo no mesmo dia, avisa de novo', async () => {
    const { service, world } = setup({
      vendors: [{ vendor: 'XPTO', failures: 4, refused: false }],
    });
    expect(await service.check(NOON)).toMatchObject({ alerts: 1 });
    world.vendors = [];
    expect(await service.check(NOON + HOUR)).toMatchObject({ problems: 0 });
    world.vendors = [{ vendor: 'XPTO', failures: 5, refused: false }];
    expect(await service.check(NOON + 2 * HOUR)).toMatchObject({ alerts: 1 });
  });

  it('falha seguida sem recusa diz quantas foram e onde acompanhar', async () => {
    const { service, texts } = setup({
      vendors: [{ vendor: 'XPTO', failures: 4, refused: false }],
    });
    await service.check(NOON);
    expect(texts()[0]).toContain('XPTO falhou nas últimas 4 chamadas de IA.');
    expect(texts()[0]).toContain('Sistema > Saúde & Disponibilidade');
  });

  it('tarefa perdida nas últimas 24 horas vira aviso com o nome da fila; a antiga não', async () => {
    const lost = (queue: string, hoursAgo: number) => ({ queue, at: NOON - hoursAgo * HOUR });
    const many = setup({
      lost: [
        lost('plan-generation', 1),
        lost('student-follow-up', 2),
        lost('student-follow-up', 3),
        lost('check-in', 30),
      ],
    });
    await many.service.check(NOON);
    expect(many.texts()).toEqual([
      'Aviso do sistema MOVIVO\n3 tarefas falharam de vez nas últimas 24 horas: Acompanhamento do aluno (2), Geração de plano (1). Veja o motivo e reprocesse em Sistema > Filas & Jobs.',
    ]);
    const one = setup({ lost: [lost('check-in', 1)] });
    await one.service.check(NOON);
    expect(one.texts()[0]).toContain('1 tarefa falhou de vez nas últimas 24 horas: Check-ins (1).');
    const old = setup({ lost: [lost('check-in', 30)] });
    expect(await old.service.check(NOON)).toMatchObject({ problems: 0 });
  });

  it.each([['DISCONNECTED'], [null], [new Error('Evolution fora')]])(
    'WhatsApp fora (%s) vai por e-mail aos administradores, só se não voltar sozinho',
    async (whatsapp) => {
      const { service, send, texts } = setup({ whatsapp, admins: ['a@x.invalid', 'b@x.invalid'] });
      expect(await service.check(NOON)).toMatchObject({ problems: 1, alerts: 0 });
      expect(await service.check(NOON + 15 * MINUTE)).toMatchObject({ alerts: 1 });
      expect(send.mock.calls.map(([mail]) => mail.to)).toEqual(['a@x.invalid', 'b@x.invalid']);
      expect(send.mock.calls[0]?.[0].text).toContain('leia o QR Code');
      expect(texts()).toEqual([]);
    },
  );

  it('e-mail que não saiu é tentado de novo na próxima volta', async () => {
    const { service, send, world, logger } = setup({ whatsapp: 'DISCONNECTED', emailOk: false });
    await service.check(NOON);
    expect(await service.check(NOON + 15 * MINUTE)).toMatchObject({ alerts: 0 });
    expect(logger.error).toHaveBeenCalledOnce();
    world.emailOk = true;
    expect(await service.check(NOON + 30 * MINUTE)).toMatchObject({ alerts: 1 });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sem WhatsApp configurado não há o que vigiar ali', async () => {
    const { service } = setup({ credentials: false, whatsapp: 'DISCONNECTED' });
    expect(await service.check(NOON)).toMatchObject({ problems: 0 });
  });

  it('roda a cada 15 minutos de dia, e só em produção', async () => {
    const broken = { vendors: [{ vendor: 'DEEPSEEK', failures: 1, refused: true }] };
    const live = setup(broken);
    await live.service.onModuleInit();
    expect(live.upsertJobScheduler).toHaveBeenCalledWith(
      'system-watch',
      { pattern: '*/15 7-22 * * *', tz: 'America/Sao_Paulo' },
      { name: 'system-watch', data: {} },
    );
    expect(await live.processors[0]?.()).toMatchObject({ status: 'CHECKED', alerts: 1 });
    const local = setup({ ...broken, appEnv: 'local' });
    expect(await local.service.watch()).toEqual({ status: 'SKIPPED', problems: 0, alerts: 0 });
    expect(local.texts()).toEqual([]);
  });
});
