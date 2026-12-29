import { getTableName, type Table } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { CareService } from './care.service';

const USER = '11111111-1111-4111-8111-111111111111';
const at = (local: string) => new Date(`${local}:00-03:00`);
const NOW = at('2026-12-18T11:00');

interface Options {
  planStart?: string | null;
  startsOn?: string | null;
  message?: Date;
  report?: Date;
  meal?: Date;
  workout?: Date;
  weight?: Date;
  outreaches?: object[];
  acquired?: boolean;
  strategy?: string;
  contact?: Record<string, string>;
}

function fakeTx(options: Options) {
  const last = (value?: Date) => [{ at: value ?? null }];
  const rows: Record<string, unknown[][]> = {
    training_plans: [
      options.planStart === null
        ? []
        : [
            {
              startsOn: options.planStart ?? '2026-12-01',
              structure: { sessions: [{ weeklyFrequency: 4 }] },
            },
          ],
    ],
    conversations: [last(options.message)],
    food_logs: [
      last(options.meal),
      options.meal ? [{ day: options.meal.toISOString().slice(0, 10) }] : [],
      [],
    ],
    session_executions: [last(options.workout), []],
    body_measurements: [
      last(options.weight),
      options.weight ? [{ day: options.weight.toISOString().slice(0, 10) }] : [],
    ],
    student_reports: [last(options.report)],
    student_preferences: [
      Object.entries(options.contact ?? {}).map(([key, value]) => ({ key, value })),
    ],
  };
  const query = (result: unknown[]) => {
    const chain = Object.assign(Promise.resolve(result), {
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
    });
    return chain;
  };
  return {
    select: () => ({
      from: (table: Table) => query(rows[getTableName(table)]?.shift() ?? last()),
    }),
  };
}

function build(options: Options = {}) {
  const strategy = options.strategy ?? 'WARM_CHECK_IN';
  const plan = {
    strategy,
    hypotheses: [],
    question: 'Como você está?',
    minimumWeek:
      strategy === 'MINIMUM_VERSION' ? { sessionsPerWeek: 2, minutesPerSession: 20 } : null,
    rationale: 'Parou de registrar.',
  };
  const runner = {
    run: vi
      .fn()
      .mockResolvedValueOnce({ output: plan })
      .mockResolvedValueOnce({ output: { messages: ['Oi, Ana! Como você está?'] } }),
  };
  const messenger = { send: vi.fn().mockResolvedValue(undefined) };
  const pipeline = { openCase: vi.fn().mockResolvedValue(undefined) };
  const outreach = {
    recent: vi.fn().mockResolvedValue(options.outreaches ?? []),
    tryAcquireToday: vi.fn().mockResolvedValue(options.acquired ?? true),
    release: vi.fn().mockResolvedValue(undefined),
    record: vi.fn().mockResolvedValue(undefined),
  };
  const commitments = { record: vi.fn().mockResolvedValue(undefined) };
  const db = {
    runAsUser: (_user: string, _role: string, run: (tx: unknown) => unknown) =>
      run(fakeTx(options)),
    runAsSystem: (run: (tx: unknown) => unknown) => run({}),
  };
  const deps = [
    db,
    runner,
    { read: vi.fn().mockResolvedValue({ slices: { identity: { biologicalSex: 'FEMALE' } } }) },
    { render: vi.fn() },
    { loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana', timezone: 'America/Sao_Paulo' }) },
    messenger,
    pipeline,
    { flushSoon: vi.fn().mockResolvedValue(undefined) },
    outreach,
    commitments,
    { trainingStartsOn: vi.fn().mockResolvedValue(options.startsOn ?? null) },
    { appendAction: vi.fn().mockResolvedValue(undefined) },
    {},
    { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() },
  ];
  const service = new CareService(
    ...(deps as unknown as ConstructorParameters<typeof CareService>),
  );
  return { service, runner, messenger, pipeline, outreach, commitments };
}

describe('CareService · contato depois de 3 dias sem registro', () => {
  it('no terceiro dia ainda não manda nada', async () => {
    const { service, messenger, runner } = build({ workout: at('2026-12-15T19:00') });
    expect(await service.daily(USER, NOW)).toEqual({ status: 'NOTHING_TO_DO' });
    expect(runner.run).not.toHaveBeenCalled();
    expect(messenger.send).not.toHaveBeenCalled();
  });

  it('com 3 dias completos sem treino nem refeição, manda um contato', async () => {
    const { service, messenger, runner, outreach, pipeline } = build({
      workout: at('2026-12-14T19:00'),
      meal: at('2026-12-13T12:00'),
    });
    expect(await service.daily(USER, NOW)).toEqual({
      status: 'SILENCE_SENT',
      level: 1,
      strategy: 'WARM_CHECK_IN',
    });
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({ daysSilent: 3, talkedRecently: false });
    expect(messenger.send).toHaveBeenCalledWith(
      USER,
      ['Oi, Ana! Como você está?'],
      'silence_1_2026-12-18',
    );
    expect(outreach.record).toHaveBeenCalledWith(USER, 'SILENCE', {
      level: 1,
      strategy: 'WARM_CHECK_IN',
    });
    expect(pipeline.openCase).not.toHaveBeenCalled();
  });

  it('quem pediu menos mensagens só é procurado a partir do sexto dia', async () => {
    const contact = { message_volume: 'FEWER' };
    const third = build({ workout: at('2026-12-14T19:00'), contact });
    expect(await third.service.daily(USER, NOW)).toEqual({ status: 'NOTHING_TO_DO' });
    const sixth = build({ workout: at('2026-12-11T19:00'), contact });
    expect(await sixth.service.daily(USER, NOW)).toMatchObject({
      status: 'SILENCE_SENT',
      level: 1,
    });
  });

  it('quem deixou a alimentação de fora não é procurado por causa de refeição', async () => {
    const { service, runner } = build({
      workout: at('2026-12-14T19:00'),
      meal: at('2026-12-13T12:00'),
      contact: { nutrition_follow_up: 'OFF' },
    });
    await service.daily(USER, NOW);
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      hasNutritionPlan: false,
      daysWithoutMealLog: null,
    });
  });

  it('basta um registro recente, de refeição ou de treino, para não mandar', async () => {
    for (const recent of [
      { meal: at('2026-12-17T12:00'), workout: at('2026-12-05T19:00') },
      { workout: at('2026-12-17T19:00'), meal: at('2026-12-05T12:00') },
    ]) {
      expect(await build(recent).service.daily(USER, NOW)).toEqual({ status: 'NOTHING_TO_DO' });
    }
  });

  it('conversar ou se pesar não conta como registro, mas o agente sabe que ele conversou', async () => {
    const { service, runner } = build({
      workout: at('2026-12-14T19:00'),
      message: at('2026-12-16T10:00'),
      report: at('2026-12-17T10:00'),
      weight: at('2026-12-17T08:00'),
    });
    expect(await service.daily(USER, NOW)).toMatchObject({ status: 'SILENCE_SENT' });
    for (const [, input] of runner.run.mock.calls) {
      expect(input).toMatchObject({ daysSilent: 3, talkedRecently: true });
    }
  });

  it('quem nunca registrou conta a partir do início, respeitando o dia que combinou começar', async () => {
    expect(await build({ planStart: '2026-12-15' }).service.daily(USER, NOW)).toMatchObject({
      status: 'SILENCE_SENT',
      level: 1,
    });
    expect(
      await build({ planStart: '2026-12-10', startsOn: '2026-12-16' }).service.daily(USER, NOW),
    ).toEqual({ status: 'NOTHING_TO_DO' });
  });

  it('não repete o contato no mesmo episódio nem no mesmo dia', async () => {
    const facts = { workout: at('2026-12-13T19:00') };
    const sent = { kind: 'SILENCE', level: 1, sentAt: at('2026-12-17T11:00').toISOString() };
    expect(await build({ ...facts, outreaches: [sent] }).service.daily(USER, NOW)).toEqual({
      status: 'NOTHING_TO_DO',
    });
    expect(await build({ ...facts, acquired: false }).service.daily(USER, NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'OTHER_CONTACT_TODAY',
    });
  });

  it('sem plano ativo não há contato', async () => {
    expect(await build({ planStart: null }).service.daily(USER, NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_PLAN',
    });
  });

  it('com 10 dias sem registro, avisa a equipe e guarda a semana mínima combinada', async () => {
    const { service, pipeline, commitments } = build({
      workout: at('2026-12-07T19:00'),
      strategy: 'MINIMUM_VERSION',
      outreaches: [
        {
          kind: 'SILENCE',
          level: 2,
          strategy: 'RESET_GOAL',
          respondedAfterHours: null,
          sentAt: at('2026-12-14T11:00').toISOString(),
        },
      ],
    });
    expect(await service.daily(USER, NOW)).toMatchObject({ level: 3 });
    expect(pipeline.openCase.mock.calls[0]?.[1].summary).toMatch(
      /^Aluno sem registrar treino nem refeição há 10 dias/,
    );
    expect(commitments.record).toHaveBeenCalled();
  });

  it('no último degrau, o aviso à equipe tem prioridade alta e texto claro sem rótulo próprio', async () => {
    const { service, pipeline } = build({
      workout: at('2026-11-20T19:00'),
      planStart: '2026-11-01',
      strategy: 'ABORDAGEM_SEM_ROTULO',
      outreaches: [
        {
          kind: 'SILENCE',
          level: 3,
          strategy: 'PERSONAL_TOUCH',
          respondedAfterHours: null,
          sentAt: at('2026-12-01T11:00').toISOString(),
        },
      ],
    });
    expect(await service.daily(USER, NOW)).toMatchObject({ level: 4 });
    const alert = pipeline.openCase.mock.calls[0]?.[1];
    expect(alert.priority).toBe('HIGH');
    expect(alert.summary).toContain('Abordagem dos agentes: contato acolhedor.');
  });

  it('sem texto válido dos agentes, libera o dia e não manda', async () => {
    const { service, runner, outreach, messenger } = build({ workout: at('2026-12-14T19:00') });
    runner.run.mockReset().mockRejectedValue(Object.create(AgentTaskError.prototype));
    expect(await service.daily(USER, NOW)).toEqual({ status: 'SKIPPED', reason: 'NO_VALID_PLAN' });
    expect(outreach.release).toHaveBeenCalledWith(USER, '2026-12-18');
    expect(messenger.send).not.toHaveBeenCalled();
  });
});
