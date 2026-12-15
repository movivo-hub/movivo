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

function build(
  options: { logs?: object[]; plan?: boolean; openQuestion?: boolean; sent?: boolean } = {},
) {
  const day = {
    structure: { meals: [{ slot: 'BREAKFAST' }, { slot: 'LUNCH' }] },
    planStartsOn: '2026-12-01',
    logs: options.logs ?? [log('2026-12-13', '2026-12-13T09:00:00')],
    dayType: 'REST',
    waterMl: null,
    raceDay: null,
  };
  const db = {
    runAsSystem: vi.fn().mockResolvedValue([
      { userId: USER, name: 'Ana', timezone: 'America/Sao_Paulo' },
      { userId: 'fuso-ruim', name: 'Bia', timezone: 'Fuso/Inexistente' },
    ]),
    runAsUser: vi.fn().mockResolvedValue(options.plan === false ? null : day),
  };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const store = {
    loadUser: vi.fn().mockResolvedValue({ firstName: 'Ana', timezone: 'America/Sao_Paulo' }),
  };
  const messenger = {
    send: vi.fn().mockResolvedValue(undefined),
    sendFixedText: vi.fn().mockResolvedValue(undefined),
  };
  const foodChat = {
    hasOpenQuestion: vi.fn().mockResolvedValue(options.openQuestion ?? false),
    markExpecting: vi.fn().mockResolvedValue(undefined),
    resolveUnanswered: vi.fn().mockResolvedValue([]),
  };
  const redis = {
    set: vi.fn().mockResolvedValue(options.sent ? null : 'OK'),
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
    {} as never,
    {} as never,
    {} as never,
    redis as never,
    keys as never,
    logger as never,
  );
  return { service, queues, messenger, foodChat, redis, logger };
}

describe('MealRoutineService · lembretes de registro', () => {
  it('a varredura agenda o lembrete só nos horários combinados', async () => {
    const { service, queues } = build();
    await service.scan(at('2026-12-14T12:00:00'));
    expect(queues.enqueue).toHaveBeenCalledWith(
      'student-follow-up',
      'meal-reminder',
      { kind: 'MEAL_REMINDER', userId: USER, at: '12:00' },
      { jobId: `meal-reminder_${USER}_2026-12-14_1200` },
    );
    queues.enqueue.mockClear();
    await service.scan(at('2026-12-14T12:30:00'));
    expect(queues.enqueue).not.toHaveBeenCalled();
  });

  it('o das 8h sai com texto fixo, sem cardápio, e marca que esperamos um registro', async () => {
    const { service, messenger, foodChat, redis } = build();
    expect(await service.reminder(USER, '08:00', at('2026-12-14T08:00:00'))).toEqual({
      status: 'SENT',
      kind: 'REMINDER',
    });
    expect(redis.set).toHaveBeenCalledWith(
      'meal-reminder:2026-12-14:0800',
      '1',
      'EX',
      129_600,
      'NX',
    );
    expect(messenger.sendFixedText).toHaveBeenCalledWith(
      USER,
      [expect.stringMatching(/^Bom dia, Ana! Lembrete do dia/)],
      'meal-reminder_2026-12-14_0800',
    );
    expect(messenger.send).not.toHaveBeenCalled();
    expect(foodChat.markExpecting).toHaveBeenCalledWith(USER);
  });

  it('o das 12h não sai para quem registrou de manhã', async () => {
    const { service, messenger } = build({
      logs: [log('2026-12-14', '2026-12-14T09:10:00'), log('2026-12-13', '2026-12-13T11:00:00')],
    });
    expect(await service.reminder(USER, '12:00', at('2026-12-14T12:00:00'))).toEqual({
      status: 'SKIPPED',
      reason: 'LOGGED_RECENTLY',
    });
    expect(messenger.sendFixedText).not.toHaveBeenCalled();
  });

  it('não sai com pergunta de refeição aberta, já enviado, sem plano ou com horário estranho', async () => {
    const now = at('2026-12-14T19:00:00');
    expect(await build({ openQuestion: true }).service.reminder(USER, '19:00', now)).toEqual({
      status: 'SKIPPED',
      reason: 'MEAL_QUESTION_OPEN',
    });
    expect(await build({ sent: true }).service.reminder(USER, '19:00', now)).toEqual({
      status: 'SKIPPED',
      reason: 'ALREADY_SENT',
    });
    expect(await build({ plan: false }).service.reminder(USER, '19:00', now)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_PLAN',
    });
    expect(await build().service.reminder(USER, '12:30', now)).toEqual({
      status: 'SKIPPED',
      reason: 'UNKNOWN_TIME',
    });
  });

  it('pausa depois de 3 dias sem registro', async () => {
    const { service } = build({ logs: [log('2026-12-10', '2026-12-10T09:00:00')] });
    expect(await service.reminder(USER, '19:00', at('2026-12-14T19:00:00'))).toEqual({
      status: 'SKIPPED',
      reason: 'PAUSED_BY_LOGGING_GAP',
    });
  });

  it('falha no envio libera o horário para tentar de novo', async () => {
    const { service, messenger, redis } = build();
    messenger.sendFixedText.mockRejectedValueOnce(new Error('whatsapp fora'));
    await expect(service.reminder(USER, '21:30', at('2026-12-14T21:30:00'))).rejects.toThrow(
      'whatsapp fora',
    );
    expect(redis.del).toHaveBeenCalledWith('meal-reminder:2026-12-14:2130');
  });

  it('conta os lembretes enviados nos últimos 3 dias pelos horários novos', async () => {
    const { service, redis } = build();
    const count = await (
      service as unknown as { remindersSent: (u: string, d: string) => Promise<number> }
    ).remindersSent(USER, '2026-12-14');
    expect(count).toBe(12);
    expect(redis.exists).toHaveBeenCalledWith('meal-reminder:2026-12-12:2130');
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
