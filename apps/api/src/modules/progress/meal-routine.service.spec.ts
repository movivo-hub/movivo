import { describe, expect, it, vi } from 'vitest';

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
