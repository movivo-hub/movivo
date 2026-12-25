import { describe, expect, it, vi } from 'vitest';

import type { FollowUpJob } from '../jobs/follow-up.contract';
import { FollowUpWorker } from './follow-up.worker';

const USER = '11111111-1111-4111-8111-111111111111';
const at = (local: string) => new Date(`${local}-03:00`);

function build(options: { started?: boolean; contact?: object; urgent?: boolean } = {}) {
  const ok = (status: string) => vi.fn().mockResolvedValue({ status });
  const deps = {
    handlers: { register: vi.fn() },
    queues: {
      enqueue: vi.fn().mockResolvedValue(undefined),
      get: vi.fn(() => ({ upsertJobScheduler: vi.fn().mockResolvedValue(undefined) })),
    },
    workers: { create: vi.fn() },
    pain: { handle: ok('PAIN') },
    feedback: { handle: ok('FEEDBACK') },
    curator: { handle: ok('CURATED') },
    nutrition: { handle: ok('NUTRITION') },
    training: { handle: ok('TRAINING') },
    specialistScan: { scan: ok('SPECIALIST_SCAN') },
    mealRoutine: {
      scan: ok('MEAL_SCAN'),
      daySummary: ok('SUMMARY'),
      answerTimeout: ok('ASSUMED'),
    },
    specialistDaily: { handle: ok('DAILY_READ') },
    snapshots: { capture: vi.fn().mockResolvedValue(true) },
    care: {
      nightly: ok('NIGHTLY'),
      closeDigest: vi.fn().mockResolvedValue({ days: 1 }),
      daily: ok('SILENCE'),
    },
    careScan: { scan: ok('CARE_SCAN') },
    cycleCare: { run: ok('CYCLE') },
    quality: { review: ok('QUALITY') },
    store: {
      loadUser: vi.fn().mockResolvedValue({ firstName: 'Rodrigo', timezone: 'America/Sao_Paulo' }),
    },
    messenger: {
      send: vi.fn().mockResolvedValue(undefined),
      sendFixedText: vi.fn().mockResolvedValue(undefined),
    },
    followUpStart: { allows: vi.fn().mockResolvedValue(options.started ?? true) },
    contact: {
      of: vi.fn().mockResolvedValue({ nutrition: true, fewerMessages: false, ...options.contact }),
    },
    forms: {
      urgentComment: vi.fn().mockResolvedValue(options.urgent ?? false),
      changeRequest: vi.fn().mockResolvedValue(undefined),
    },
    logger: { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const worker = new FollowUpWorker(
    ...(Object.values(deps) as unknown as ConstructorParameters<typeof FollowUpWorker>),
  );
  return { worker, ...deps };
}

describe('FollowUpWorker', () => {
  it('o processador da fila usa o mesmo caminho de cada tarefa', async () => {
    const { worker, workers, mealRoutine } = build();
    await worker.onModuleInit();
    const processor = workers.create.mock.calls[0]?.[1] as (job: { data: FollowUpJob }) => unknown;
    expect(await processor({ data: { kind: 'MEAL_SCAN' } })).toEqual({ status: 'MEAL_SCAN' });
    expect(mealRoutine.scan).toHaveBeenCalled();
  });

  it('cada tarefa vai para o seu especialista', async () => {
    const { worker } = build();
    const cases: Array<[FollowUpJob, unknown]> = [
      [{ kind: 'SCAN', scriptId: 'meal-routine-scan' }, { status: 'MEAL_SCAN' }],
      [{ kind: 'SCAN', scriptId: 'care-scan', force: true }, { status: 'CARE_SCAN' }],
      [{ kind: 'SCAN' }, { status: 'SPECIALIST_SCAN' }],
      [{ kind: 'CARE_SCAN' }, { status: 'CARE_SCAN' }],
      [
        { kind: 'QUALITY_REVIEW', userId: USER, dedupeId: 'd', flow: 'f', text: 't' },
        { status: 'QUALITY' },
      ],
      [{ kind: 'PAIN', userId: USER, executionId: 'e' }, { status: 'PAIN' }],
      [{ kind: 'WORKOUT_FEEDBACK', userId: USER, executionId: 'e' }, { status: 'FEEDBACK' }],
      [{ kind: 'SPECIALIST_DAILY', userId: USER, source: 'CHAT' }, { status: 'DAILY_READ' }],
      [{ kind: 'DAY_SUMMARY', userId: USER }, { status: 'SUMMARY' }],
      [{ kind: 'NUTRITION_FOLLOW_UP', userId: USER }, { status: 'NUTRITION' }],
      [{ kind: 'TRAINING_FOLLOW_UP', userId: USER }, { status: 'TRAINING' }],
      [{ kind: 'MEMORY_CURATE', userId: USER }, { status: 'CURATED' }],
      [{ kind: 'CARE', userId: USER, task: 'NIGHTLY' }, { status: 'NIGHTLY' }],
      [{ kind: 'CARE', userId: USER, task: 'DIGEST_CLOSE' }, { days: 1 }],
      [
        { kind: 'CARE', userId: USER, task: 'DAILY' },
        { cycle: { status: 'CYCLE' }, care: { status: 'SILENCE' } },
      ],
      [{ kind: 'MEAL_ANSWER_TIMEOUT', userId: USER, logId: 'log-1' }, { status: 'ASSUMED' }],
    ];
    for (const [job, expected] of cases) {
      expect(await worker.process(job, at('2026-12-14T12:30:00'))).toEqual(expected);
    }
  });

  it('antes de o acompanhamento começar, nada de cobrança; o que o aluno fez segue normal', async () => {
    const { worker, care, pain, followUpStart } = build({ started: false });
    expect(await worker.process({ kind: 'CARE', userId: USER, task: 'DAILY' })).toEqual({
      status: 'SKIPPED',
      reason: 'FOLLOW_UP_NOT_STARTED',
    });
    expect(care.daily).not.toHaveBeenCalled();
    expect(followUpStart.allows).toHaveBeenCalledWith(USER, 'DAILY', expect.any(Date));
    expect(await worker.process({ kind: 'PAIN', userId: USER, executionId: 'e' })).toEqual({
      status: 'PAIN',
    });
    expect(pain.handle).toHaveBeenCalled();
  });

  it('o que o aluno pediu para não receber não sai; o resto do acompanhamento segue', async () => {
    const declined = { status: 'SKIPPED', reason: 'DECLINED_BY_STUDENT' };
    const nutrition: FollowUpJob = { kind: 'NUTRITION_FOLLOW_UP', userId: USER };
    const summary: FollowUpJob = { kind: 'DAY_SUMMARY', userId: USER };
    const training: FollowUpJob = { kind: 'TRAINING_FOLLOW_UP', userId: USER };

    const noFood = build({ contact: { nutrition: false } });
    expect(await noFood.worker.process(nutrition)).toEqual(declined);
    expect(await noFood.worker.process(summary)).toEqual(declined);
    expect(await noFood.worker.process(training)).toEqual({ status: 'TRAINING' });

    const fewer = build({ contact: { fewerMessages: true } });
    expect(await fewer.worker.process(summary)).toEqual(declined);
    expect(await fewer.worker.process(nutrition)).toEqual({ status: 'NUTRITION' });
  });

  it('mensagem adiada pelo limite volta a passar pelo mensageiro', async () => {
    const { worker, messenger } = build();
    const job: FollowUpJob = {
      kind: 'DEFERRED_MESSAGE',
      userId: USER,
      messages: ['Boa noite!'],
      dedupeId: 'nutrition_u_2026-12-13',
    };
    expect(await worker.process(job)).toEqual({ status: 'SENT' });
    expect(messenger.send).toHaveBeenCalledWith(USER, ['Boa noite!'], 'nutrition_u_2026-12-13');
  });

  it('texto fixo adiado volta sem passar pela auditoria de qualidade', async () => {
    const { worker, messenger } = build();
    const job: FollowUpJob = {
      kind: 'DEFERRED_MESSAGE',
      userId: USER,
      messages: ['Bom dia!'],
      dedupeId: 'cycle_reassessment_c1',
      fixedText: true,
    };
    expect(await worker.process(job)).toEqual({ status: 'SENT' });
    expect(messenger.sendFixedText).toHaveBeenCalledWith(
      USER,
      ['Bom dia!'],
      'cycle_reassessment_c1',
    );
    expect(messenger.send).not.toHaveBeenCalled();
  });

  it('cobrança antiga que ficou na fila é descartada sem mandar nada', async () => {
    const { worker, messenger } = build();
    for (const kind of ['MEAL_REMINDER', 'LOGGING_GAP', 'MISSED_SESSION']) {
      expect(await worker.process({ kind, userId: USER } as unknown as FollowUpJob)).toEqual({
        status: 'SKIPPED',
        reason: 'RETIRED_JOB',
      });
    }
    expect(messenger.send).not.toHaveBeenCalled();
  });

  it('treino perdido não gera mensagem ao aluno', async () => {
    const { worker, handlers } = build();
    await worker.onModuleInit();
    const types = handlers.register.mock.calls.flatMap(([handler]) => handler.eventTypes);
    expect(types).toEqual(['SessionExecuted', 'CheckInSubmitted']);
  });

  it('treino contado no chat entra no retrato, sem comentário nem leitura repetida', async () => {
    const { worker, handlers, queues, snapshots } = build();
    await worker.onModuleInit();
    const { handle } = handlers.register.mock.calls[0]?.[0] as {
      handle: (event: unknown) => Promise<void>;
    };
    const executed = (quiet: boolean) => ({
      type: 'SessionExecuted',
      userId: USER,
      payload: { executionId: 'e', painCount: 0, status: 'COMPLETED', quiet },
    });
    await handle(executed(true));
    expect(snapshots.capture).toHaveBeenCalledWith(USER, 'e');
    expect(queues.enqueue).not.toHaveBeenCalled();
    await handle(executed(false));
    expect(queues.enqueue).toHaveBeenCalledWith(
      expect.any(String),
      'workout-feedback',
      { kind: 'WORKOUT_FEEDBACK', userId: USER, executionId: 'e' },
      expect.anything(),
    );
  });

  const eventHandlers = async (options: Parameters<typeof build>[0] = {}) => {
    const built = build(options);
    await built.worker.onModuleInit();
    const [executed, answered] = built.handlers.register.mock.calls.map(
      ([handler]) => (handler as { handle: (event: unknown) => Promise<void> }).handle,
    );
    return { ...built, executed, answered };
  };

  it('comentário que pede resposta na hora vai para a conversa no lugar do retorno', async () => {
    const { executed, forms, queues } = await eventHandlers({ urgent: true });
    const finished = { executionId: 'e', painCount: 0, status: 'COMPLETED', quiet: false };
    await executed?.({ userId: USER, payload: finished });
    await executed?.({ userId: USER, payload: { ...finished, status: 'ABANDONED' } });
    expect(forms.urgentComment).toHaveBeenCalledTimes(2);
    expect(queues.enqueue).not.toHaveBeenCalled();
    await executed?.({ userId: USER, payload: { ...finished, painCount: 1 } });
    expect(queues.enqueue).toHaveBeenCalledWith(
      expect.any(String),
      'pain-guidance',
      { kind: 'PAIN', userId: USER, executionId: 'e' },
      expect.anything(),
    );
  });

  it('check-in do dia pede leitura; o da semana leva o pedido de mudança à conversa', async () => {
    const { answered, forms, queues } = await eventHandlers();
    await answered?.({ userId: USER, payload: { scope: 'DAILY', onDate: '2026-12-22' } });
    expect(queues.enqueue).toHaveBeenCalledOnce();
    expect(forms.changeRequest).not.toHaveBeenCalled();
    await answered?.({ userId: USER, payload: { checkInId: 'c', kind: 'WEEKLY' } });
    expect(forms.changeRequest).toHaveBeenCalledWith(USER, 'c');
    await answered?.({ userId: null, payload: { checkInId: 'c' } });
    expect(forms.changeRequest).toHaveBeenCalledOnce();
    expect(queues.enqueue).toHaveBeenCalledOnce();
  });

  it('o prazo da pergunta leva o registro', async () => {
    const { worker, mealRoutine } = build();
    const now = at('2026-12-14T12:00:00');
    await worker.process({ kind: 'MEAL_ANSWER_TIMEOUT', userId: USER, logId: 'log-1' }, now);
    expect(mealRoutine.answerTimeout).toHaveBeenCalledWith(USER, 'log-1', now);
  });

  it('o prazo da pergunta não depende do início do acompanhamento', async () => {
    const { worker, followUpStart } = build({ started: false });
    expect(
      await worker.process({ kind: 'MEAL_ANSWER_TIMEOUT', userId: USER, logId: 'log-1' }),
    ).toEqual({ status: 'ASSUMED' });
    expect(followUpStart.allows).not.toHaveBeenCalled();
  });
});
