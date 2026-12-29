import { beforeEach, describe, expect, it, vi } from 'vitest';

const loadEligibleStudents = vi.hoisted(() => vi.fn());
vi.mock('../training/eligibility', async (original) => ({
  ...(await original<object>()),
  loadEligibleStudents,
}));

import { ReassessmentWorker } from './reassessment.worker';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const ID = '66666666-6666-4666-8666-666666666666';
const at = (time: string) => new Date(`2027-01-10T${time}:00-03:00`);

function build({ opened = 'OPENED', renewed = false, stuck = [] as object[], marked = 0 } = {}) {
  const upsertJobScheduler = vi.fn().mockResolvedValue(undefined);
  const deps = {
    workers: { create: vi.fn() },
    queues: { get: vi.fn(() => ({ upsertJobScheduler })) },
    handlers: { register: vi.fn() },
    db: {},
    reassessments: {
      openDue: vi.fn().mockResolvedValue({ status: opened }),
      renewUnanswered: vi.fn().mockResolvedValue(renewed),
      stuckRenewals: vi.fn().mockResolvedValue(stuck),
      enqueueRenewal: vi.fn().mockResolvedValue(undefined),
      retryFromCase: vi.fn().mockResolvedValue(true),
    },
    renewal: { handle: vi.fn().mockResolvedValue('renovado'), fail: vi.fn() },
    redis: { exists: vi.fn().mockResolvedValue(marked), set: vi.fn().mockResolvedValue('OK') },
    keys: { forUser: (...parts: string[]) => parts.join(':') },
    logger: { setContext: vi.fn(), warn: vi.fn() },
  };
  const worker = new ReassessmentWorker(
    ...(Object.values(deps) as unknown as ConstructorParameters<typeof ReassessmentWorker>),
  );
  return { ...deps, worker, upsertJobScheduler };
}

beforeEach(() => {
  loadEligibleStudents
    .mockReset()
    .mockResolvedValue([{ userId: USER, name: 'Ana', timezone: 'America/Sao_Paulo' }]);
});

describe('ReassessmentWorker · varredura', () => {
  it('às 16h do aluno abre a reavaliação e não repete no mesmo dia', async () => {
    const t = build();
    await expect(t.worker.scan(at('16:00'))).resolves.toEqual({
      status: 'SCANNED',
      eligible: 1,
      opened: 1,
      renewed: 0,
      resumed: 0,
    });
    expect(t.reassessments.renewUnanswered).not.toHaveBeenCalled();
    expect(t.redis.set).toHaveBeenCalledWith(
      `${USER}:cycle-reassessment:day:2027-01-10`,
      '1',
      'EX',
      172_800,
    );
    const again = build({ marked: 1 });
    await again.worker.scan(at('16:00'));
    expect(again.reassessments.openDue).not.toHaveBeenCalled();
  });

  it('nada a abrir: renova o ciclo de quem não respondeu', async () => {
    const t = build({ opened: 'SKIPPED', renewed: true });
    await expect(t.worker.scan(at('16:00'))).resolves.toMatchObject({ opened: 0, renewed: 1 });
    const nothing = build({ opened: 'SKIPPED' });
    await expect(nothing.worker.scan(at('16:00'))).resolves.toMatchObject({ renewed: 0 });
  });

  it('fora do horário só abre quando a equipe manda rodar agora', async () => {
    const t = build();
    await t.worker.scan(at('09:00'));
    expect(t.reassessments.openDue).not.toHaveBeenCalled();
    await t.worker.scan(at('09:00'), { force: true });
    expect(t.reassessments.openDue).toHaveBeenCalledOnce();
  });

  it('falha de um aluno não marca o dia e não segura os demais', async () => {
    const t = build();
    t.reassessments.openDue.mockRejectedValue(new Error('banco fora'));
    await expect(t.worker.scan(at('16:00'))).resolves.toMatchObject({ opened: 0 });
    expect(t.redis.set).not.toHaveBeenCalled();
    expect(t.logger.warn).toHaveBeenCalledOnce();
  });

  it('próximo ciclo parado volta para a fila, e o que passou do limite vai para a equipe', async () => {
    const t = build({
      stuck: [
        { id: ID, userId: USER, attempt: '7', expired: false },
        { id: 'velho', userId: USER, attempt: '7', expired: true },
      ],
    });
    await expect(t.worker.scan(at('09:00'))).resolves.toMatchObject({ resumed: 2 });
    expect(t.reassessments.enqueueRenewal).toHaveBeenCalledExactlyOnceWith(USER, ID, '7');
    expect(t.renewal.fail).toHaveBeenCalledExactlyOnceWith(
      USER,
      'velho',
      'três dias de tentativas sem concluir',
    );
  });
});

describe('ReassessmentWorker · início', () => {
  it('a fila renova um ciclo pedido ou faz a varredura de cada minuto', async () => {
    const t = build();
    await t.worker.onModuleInit();
    const process = t.workers.create.mock.calls[0]?.[1] as (job: object) => Promise<unknown>;
    await expect(
      process({ data: { kind: 'RENEW', userId: USER, reassessmentId: ID } }),
    ).resolves.toBe('renovado');
    expect(t.renewal.handle).toHaveBeenCalledWith(USER, ID);
    await expect(process({ data: { kind: 'SCAN' } })).resolves.toMatchObject({
      status: 'SCANNED',
    });
    expect(t.upsertJobScheduler).toHaveBeenCalledWith(
      'cycle-reassessment-scan',
      { pattern: '* * * * *', tz: 'UTC' },
      expect.anything(),
    );
  });

  it('"tentar de novo" num caso de falha repete a renovação daquele caso', async () => {
    const t = build();
    await t.worker.onModuleInit();
    const { handle } = t.handlers.register.mock.calls[0]?.[0] as {
      handle: (event: object) => Promise<void>;
    };
    const payload = { exceptionCaseId: 'caso-1', kind: 'DECISION_FAILURE', outcome: 'RESOLVED' };
    await handle({ id: 'evt-1', userId: null, payload });
    await handle({ id: 'evt-1', userId: USER, payload: { ...payload, kind: 'PROTOCOL_REVIEW' } });
    await handle({ id: 'evt-1', userId: USER, payload: { ...payload, outcome: 'REJECTED' } });
    expect(t.reassessments.retryFromCase).not.toHaveBeenCalled();
    await handle({ id: 'evt-1', userId: USER, payload });
    expect(t.reassessments.retryFromCase).toHaveBeenCalledWith(USER, 'caso-1', 'evt-1');
  });
});
