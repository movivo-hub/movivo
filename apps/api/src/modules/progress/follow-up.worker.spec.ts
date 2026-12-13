import { describe, expect, it, vi } from 'vitest';

import type { FollowUpJob } from '../jobs/follow-up.contract';
import { FollowUpWorker } from './follow-up.worker';

const USER = '11111111-1111-4111-8111-111111111111';
const at = (local: string) => new Date(`${local}-03:00`);

function build(options: { started?: boolean; delays?: object[] } = {}) {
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
    missed: { handle: ok('MISSED') },
    curator: { handle: ok('CURATED') },
    nutrition: { handle: ok('NUTRITION') },
    training: { handle: ok('TRAINING') },
    specialistScan: { scan: ok('SPECIALIST_SCAN') },
    mealRoutine: {
      scan: ok('MEAL_SCAN'),
      reminder: ok('REMINDER'),
      daySummary: ok('SUMMARY'),
      loggingGap: ok('GAP'),
    },
    specialistDaily: { handle: ok('DAILY_READ') },
    snapshots: {},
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
    messenger: { send: vi.fn().mockResolvedValue(undefined) },
    followUpStart: { allows: vi.fn().mockResolvedValue(options.started ?? true) },
    mealTiming: { delaysOn: vi.fn().mockResolvedValue(options.delays ?? []) },
    logger: { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  };
  const worker = new FollowUpWorker(
    ...(Object.values(deps) as ConstructorParameters<typeof FollowUpWorker>),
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
      [{ kind: 'LOGGING_GAP', userId: USER }, { status: 'GAP' }],
      [{ kind: 'MISSED_SESSION', userId: USER }, { status: 'MISSED' }],
      [{ kind: 'NUTRITION_FOLLOW_UP', userId: USER }, { status: 'NUTRITION' }],
      [{ kind: 'TRAINING_FOLLOW_UP', userId: USER }, { status: 'TRAINING' }],
      [{ kind: 'MEMORY_CURATE', userId: USER }, { status: 'CURATED' }],
      [{ kind: 'CARE', userId: USER, task: 'NIGHTLY' }, { status: 'NIGHTLY' }],
      [{ kind: 'CARE', userId: USER, task: 'DIGEST_CLOSE' }, { days: 1 }],
      [
        { kind: 'CARE', userId: USER, task: 'DAILY' },
        { cycle: { status: 'CYCLE' }, care: { status: 'SILENCE' } },
      ],
      [
        { kind: 'MEAL_REMINDER', userId: USER, slot: 'LUNCH', postponed: true },
        { status: 'REMINDER' },
      ],
    ];
    for (const [job, expected] of cases) {
      expect(await worker.process(job, at('2026-12-14T12:30:00'))).toEqual(expected);
    }
  });

  it('antes de o acompanhamento começar, nada de cobrança; o que o aluno fez segue normal', async () => {
    const { worker, missed, pain, followUpStart } = build({ started: false });
    expect(await worker.process({ kind: 'MISSED_SESSION', userId: USER })).toEqual({
      status: 'SKIPPED',
      reason: 'FOLLOW_UP_NOT_STARTED',
    });
    expect(missed.handle).not.toHaveBeenCalled();
    expect(followUpStart.allows).toHaveBeenCalledWith(USER, 'MISSED_SESSION', expect.any(Date));
    expect(await worker.process({ kind: 'PAIN', userId: USER, executionId: 'e' })).toEqual({
      status: 'PAIN',
    });
    expect(pain.handle).toHaveBeenCalled();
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

  it('almoço avisado para as 17h: o lembrete do lanche não sai e o do almoço espera', async () => {
    const { worker, queues, mealRoutine } = build({ delays: [{ slot: 'LUNCH', at: '17:00' }] });
    expect(
      await worker.process(
        { kind: 'MEAL_REMINDER', userId: USER, slot: 'AFTERNOON_SNACK' },
        at('2026-12-13T15:30:00'),
      ),
    ).toEqual({ status: 'SKIPPED' });
    expect(
      await worker.process(
        { kind: 'MEAL_REMINDER', userId: USER, slot: 'LUNCH' },
        at('2026-12-13T12:30:00'),
      ),
    ).toEqual({ status: 'POSTPONED' });
    expect(queues.enqueue).toHaveBeenCalledWith(
      'student-follow-up',
      'meal-reminder',
      { kind: 'MEAL_REMINDER', userId: USER, slot: 'LUNCH', postponed: true },
      { jobId: `meal-reminder_${USER}_2026-12-13_LUNCH_later`, delay: 270 * 60_000 },
    );
    expect(
      await worker.process(
        { kind: 'MEAL_REMINDER', userId: USER, slot: 'DINNER' },
        at('2026-12-13T19:30:00'),
      ),
    ).toEqual({ status: 'REMINDER' });
    expect(mealRoutine.reminder).toHaveBeenCalledWith(USER, 'DINNER');
  });

  it('fuso inválido não trava o lembrete', async () => {
    const { worker, store, mealTiming } = build();
    store.loadUser.mockResolvedValueOnce({ firstName: null, timezone: 'Fuso/Inexistente' });
    expect(await worker.process({ kind: 'MEAL_REMINDER', userId: USER, slot: 'LUNCH' })).toEqual({
      status: 'REMINDER',
    });
    expect(mealTiming.delaysOn).not.toHaveBeenCalled();
  });
});
