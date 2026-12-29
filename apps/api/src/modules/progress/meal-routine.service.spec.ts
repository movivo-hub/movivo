import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  dailyCheckIns,
  foodLogs,
  nutritionPlans,
  scheduledSessions,
} from '../../core/database/schema';
import type { DayReviewInput } from './meal-routine-tasks';
import { MealRoutineService } from './meal-routine.service';

const USER = '11111111-1111-4111-8111-111111111111';
const at = (local: string) => new Date(`${local}-03:00`);
const log = (loggedOn: string, createdAt: string) => ({
  loggedOn,
  slot: 'BREAKFAST',
  energyKcal: 300,
  proteinG: 20,
  carbsG: 30,
  fatG: 10,
  createdAt: at(createdAt),
});

function build() {
  const day = {
    structure: { meals: [{ slot: 'BREAKFAST' }, { slot: 'LUNCH' }] },
    planStartsOn: '2026-12-01',
    logs: [log('2026-12-13', '2026-12-13T09:00:00')],
    dayType: 'REST',
    waterMl: null,
    raceDay: null,
  };
  const db = {
    runAsSystem: vi.fn().mockResolvedValue([
      { userId: USER, name: 'Ana', timezone: 'America/Sao_Paulo' },
      { userId: 'fuso-ruim', name: 'Bia', timezone: 'Fuso/Inexistente' },
    ]),
    runAsUser: vi.fn().mockResolvedValue(day),
  };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const store = {
    loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana', timezone: 'America/Sao_Paulo' }),
  };
  const messenger = {
    send: vi.fn().mockResolvedValue(undefined),
  };
  const foodChat = {
    resolveUnanswered: vi.fn().mockResolvedValue([]),
  };
  const redis = {
    set: vi.fn().mockResolvedValue('OK'),
    del: vi.fn().mockResolvedValue(1),
    exists: vi.fn().mockResolvedValue(1),
  };
  const keys = { forUser: (_user: string, ...parts: string[]) => parts.join(':') };
  const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const service = new MealRoutineService(
    db as never,
    queues as never,
    {} as never,
    {} as never,
    {} as never,
    store as never,
    messenger as never,
    foodChat as never,
    redis as never,
    keys as never,
    logger as never,
  );
  return { service, queues, messenger, foodChat, redis, logger };
}

describe('MealRoutineService · varredura', () => {
  it('não agenda lembrete de refeição nem cobrança de registro em nenhum horário do dia', async () => {
    const { service, queues } = build();
    for (let hour = 0; hour < 19; hour += 1) {
      for (const minute of ['00', '30']) {
        await service.scan(at(`2026-12-14T${String(hour).padStart(2, '0')}:${minute}:00`));
      }
    }
    expect(queues.enqueue).not.toHaveBeenCalled();
  });

  it('à noite agenda só o resumo do dia', async () => {
    const { service, queues } = build();
    await service.scan(at('2026-12-14T21:30:00'));
    expect(queues.enqueue.mock.calls).toEqual([
      [
        'student-follow-up',
        'day-summary',
        { kind: 'DAY_SUMMARY', userId: USER },
        { jobId: `day-summary_${USER}_2026-12-14_2130` },
      ],
    ]);
  });
});

describe('MealRoutineService · prazo da pergunta da refeição', () => {
  it('sem resposta, manda o registro assumido pelo horário', async () => {
    const { service, foodChat, messenger } = build();
    foodChat.resolveUnanswered.mockResolvedValueOnce([
      'Como não tive sua resposta...',
      'Registrei',
    ]);
    const now = at('2026-12-14T14:10:00');
    expect(await service.answerTimeout(USER, 'log-1', now)).toEqual({
      status: 'SENT',
      kind: 'MEAL_ASSUMED',
    });
    expect(foodChat.resolveUnanswered).toHaveBeenCalledWith(USER, 'log-1', now);
    expect(messenger.send).toHaveBeenCalledWith(
      USER,
      ['Como não tive sua resposta...', 'Registrei'],
      'meal-answer_log-1',
    );
  });

  it('já respondida, não manda nada', async () => {
    const { service, messenger } = build();
    expect(await service.answerTimeout(USER, 'log-1')).toEqual({
      status: 'SKIPPED',
      reason: 'ANSWERED',
    });
    expect(messenger.send).not.toHaveBeenCalled();
  });
});

describe('MealRoutineService · fechamento do dia', () => {
  const targets = {
    energyKcal: { min: 1_700, max: 1_800 },
    proteinG: 100,
    carbsG: 180,
    fatG: 60,
    fiberG: 28,
    waterMl: 2_500,
  };
  const structure = {
    strategy: 'DEFICIT',
    trainingDay: targets,
    restDay: targets,
    meals: [{ slot: 'LUNCH' }, { slot: 'DINNER' }],
  };
  const eaten = (
    loggedOn: string,
    meal: string,
    energyKcal: number,
    { food = 'Arroz com feijão', unmatchedItems = 0 } = {},
  ) => ({
    loggedOn,
    meal,
    items: [{ foodItemId: null, label: food, grams: 200, portionSource: 'DECLARED' }],
    totals: { energyKcal, proteinG: 50, carbsG: 80, fatG: 25, fiberG: 6, unmatchedItems },
    createdAt: at(`${loggedOn}T12:00:00`),
  });
  const NIGHT = at('2026-12-14T23:30:00');

  function closing(
    logs: unknown[],
    run: (input: DayReviewInput) => unknown,
    { restDayNote, trainsToday = false }: { restDayNote?: string; trainsToday?: boolean } = {},
  ) {
    const { db } = fakeTransaction([
      [nutritionPlans, [{ structure: { ...structure, restDayNote }, startsOn: '2026-12-01' }]],
      [scheduledSessions, trainsToday ? [{ date: '2026-12-14' }] : []],
      [foodLogs, logs],
      [dailyCheckIns, [{ waterMl: 1_000 }]],
    ]);
    const inputs: DayReviewInput[] = [];
    const messenger = { send: vi.fn(async () => undefined) };
    const logger = { setContext: vi.fn(), warn: vi.fn() };
    const redis = { set: vi.fn(async () => 'OK'), del: vi.fn(async () => 1) };
    const service = new MealRoutineService(
      db,
      {} as never,
      {
        run: vi.fn(async (_task: unknown, input: DayReviewInput) => {
          inputs.push(input);
          return { output: run(input), modelRunIds: [] };
        }),
      } as never,
      { read: async () => ({ slices: { identity: { biologicalSex: 'FEMALE' } } }) } as never,
      {} as never,
      { loadUser: async () => ({ firstName: 'Ana', timezone: 'America/Sao_Paulo' }) } as never,
      messenger as never,
      {} as never,
      redis as never,
      { forUser: (...parts: string[]) => parts.join(':') } as never,
      logger as never,
    );
    return { service, inputs, messenger, logger, redis };
  }

  it('entrega à nutricionista os alimentos, a fibra e o que mais pesou no dia', async () => {
    const { service, inputs, messenger } = closing(
      [
        eaten('2026-12-12', 'LUNCH', 900),
        eaten('2026-12-13', 'LUNCH', 1_100),
        eaten('2026-12-14', 'LUNCH', 1_300, { food: 'Suco de laranja' }),
        eaten('2026-12-14', 'DINNER', 900, { food: 'Suco de uva' }),
      ],
      () => ({ note: 'Amanhã, troque os sucos pela fruta inteira.' }),
    );

    expect(await service.daySummary(USER, NIGHT)).toEqual({ status: 'SENT', kind: 'DAY_SUMMARY' });
    expect(inputs[0]).toMatchObject({
      dayType: 'REST',
      targets: { fiberG: 28 },
      consumed: { energyKcal: 2_200, fiberG: 12 },
      waterMl: 1_000,
      missingMeals: [],
      signals: [
        { kind: 'ENERGY_HIGH' },
        { kind: 'FIBER_LOW' },
        { kind: 'SWEET_DRINKS', foods: ['Suco de laranja', 'Suco de uva'] },
        { kind: 'WATER_LOW' },
      ],
      last7DaysAverage: { days: 2, energyKcal: 1_000, proteinG: 50 },
    });
    expect(inputs[0]?.meals[0]).toEqual({
      label: 'Almoço',
      energyKcal: 1_300,
      proteinG: 50,
      foods: ['Suco de laranja'],
    });
    expect(messenger.send).toHaveBeenCalledWith(
      USER,
      [
        expect.stringContaining('Calorias consumidas: 2.200 kcal'),
        'Amanhã, troque os sucos pela fruta inteira.',
      ],
      'day-summary_2026-12-14',
    );
  });

  it('refeição sem registro ou alimento sem número não vira "comeu pouco"', async () => {
    const missing = closing([eaten('2026-12-14', 'LUNCH', 600)], () => ({ note: 'Bom almoço.' }));
    await missing.service.daySummary(USER, NIGHT);
    expect(missing.inputs[0]).toMatchObject({ missingMeals: ['Jantar'], signals: [] });
    expect(missing.inputs[0]?.last7DaysAverage).toBeNull();

    const unknownFood = closing(
      [
        eaten('2026-12-14', 'LUNCH', 600),
        eaten('2026-12-14', 'DINNER', 200, { unmatchedItems: 1 }),
      ],
      () => ({ note: 'Bom almoço.' }),
    );
    await unknownFood.service.daySummary(USER, NIGHT);
    expect(unknownFood.inputs[0]?.signals).toEqual([]);
  });

  it('dia de treino usa a meta do treino, e o cardápio de outro dia não entra na leitura', async () => {
    const { service, inputs } = closing(
      [eaten('2026-12-14', 'LUNCH', 1_000), eaten('2026-12-14', 'DINNER', 750)],
      () => ({ note: 'Dia bem fechado.' }),
      { trainsToday: true, restDayNote: 'Nos dias sem treino, pule o pré-treino.' },
    );
    expect(await service.daySummary(USER, NIGHT)).toMatchObject({ status: 'SENT' });
    expect(inputs[0]).toMatchObject({ dayType: 'TRAINING', consumed: { energyKcal: 1_750 } });
  });

  it('sem a leitura da nutricionista, os números do dia seguem mesmo assim', async () => {
    const { service, messenger, logger } = closing([eaten('2026-12-14', 'LUNCH', 600)], () => {
      throw new AgentTaskError('nutrition.review_day', [], []);
    });
    expect(await service.daySummary(USER, NIGHT)).toMatchObject({ status: 'SENT' });
    expect(messenger.send).toHaveBeenCalledWith(
      USER,
      [expect.stringContaining('Calorias consumidas: 600 kcal')],
      'day-summary_2026-12-14',
    );
    expect(logger.warn).toHaveBeenCalled();
  });

  it('falha inesperada libera o fechamento para uma nova tentativa', async () => {
    const { service, redis } = closing([eaten('2026-12-14', 'LUNCH', 600)], () => {
      throw new Error('banco fora do ar');
    });
    await expect(service.daySummary(USER, NIGHT)).rejects.toThrow('banco fora do ar');
    expect(redis.del).toHaveBeenCalled();
  });
});
