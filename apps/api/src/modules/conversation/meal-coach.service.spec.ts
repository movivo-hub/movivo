import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { MealCoachService, type MealCoachRequest } from './meal-coach.service';
import {
  MEAL_SUGGESTION_FAILED_MESSAGE,
  MEAL_SUGGESTION_UNCOUNTED_NOTE,
  NO_NUTRITION_PLAN_MESSAGE,
} from './messages';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-14T20:49:00Z');
const DAYS = { energyKcal: { min: 1_900, max: 2_100 } };
const PLAN = {
  strategy: 'DEFICIT',
  trainingDay: DAYS,
  restDay: DAYS,
  meals: [
    {
      slot: 'LUNCH',
      energyShare: 0.25,
      proteinG: 35,
      options: [
        {
          title: 'Opção 1',
          items: [{ name: 'arroz branco cozido', grams: 120, swaps: [{ name: 'batata' }] }],
        },
      ],
    },
    { slot: 'DINNER', energyShare: 0.25, proteinG: 30 },
  ],
};
const DAY = {
  dayType: 'TRAINING',
  targets: { energyKcal: { min: 1_900, max: 2_100 }, proteinG: 85 },
  totals: { energyKcal: 1_491, proteinG: 72 },
  logs: [{ meal: 'LUNCH', confirmed: true }],
};
const SUGGESTION = {
  action: 'SUGGEST',
  reply: 'Dá para montar um jantar com o que você tem.',
  meal: {
    items: [
      { label: 'macarrão de trigo cozido', grams: 150 },
      { label: 'nuggets de frango empanado', grams: 100 },
    ],
  },
};
const totals = (energyKcal: number, unmatchedItems = 0) => ({
  energyKcal,
  proteinG: 22,
  carbsG: 60,
  fatG: 15,
  unmatchedItems,
});
const estimated = (energyKcal: number, unmatchedItems = 0) => ({
  items: SUGGESTION.meal.items,
  totals: totals(energyKcal, unmatchedItems),
});

function build(over: { plan?: unknown; runs?: unknown[]; estimates?: unknown[] } = {}) {
  const foods = {
    activePlan: vi.fn().mockResolvedValue('plan' in over ? over.plan : PLAN),
    day: vi.fn().mockResolvedValue(DAY),
    estimate: vi.fn(),
  };
  for (const value of over.estimates ?? [estimated(500)]) {
    foods.estimate.mockResolvedValueOnce(value);
  }
  const runner = { run: vi.fn() };
  for (const value of over.runs ?? [SUGGESTION]) {
    if (value instanceof Error) runner.run.mockRejectedValueOnce(value);
    else runner.run.mockResolvedValueOnce({ output: value });
  }
  const candidates = {
    preferencesOf: vi.fn().mockResolvedValue({ dislikedFoods: null, allergenTerms: [] }),
  };
  const state = { read: vi.fn().mockResolvedValue({ slices: { identity: {} }, version: 1 }) };
  const methodology = { render: vi.fn() };
  const logger = { setContext: vi.fn(), warn: vi.fn() };
  const service = new MealCoachService(
    foods as never,
    candidates as never,
    runner as never,
    state as never,
    methodology as never,
    logger as never,
  );
  return { service, foods, runner, logger };
}

const request = (over: Partial<MealCoachRequest> = {}): MealCoachRequest => ({
  userId: USER,
  text: 'Eu só tenho agora pra janta macarrão parafuso e nuggets',
  slot: 'DINNER',
  avoid: null,
  pantry: 'macarrão parafuso e nuggets',
  dietaryRestrictions: [],
  timezone: 'America/Sao_Paulo',
  now: NOW,
  ...over,
});

describe('MealCoachService · orientação de refeição', () => {
  it('sem plano ativo avisa que a sugestão depende do plano', async () => {
    const { service, runner } = build({ plan: null });
    expect(await service.handle(request())).toEqual({
      status: 'INFORMED',
      reply: NO_NUTRITION_PLAN_MESSAGE,
    });
    expect(runner.run).not.toHaveBeenCalled();
  });

  it('refeição que não está no plano pergunta qual delas', async () => {
    const { service } = build();
    const reply = await service.handle(request({ slot: 'SUPPER' }));
    expect(reply.status).toBe('ASKED');
    expect(reply.reply).toMatch(/Almoço, Jantar/);
  });

  it('sem refeição dita usa a do relógio para orientar', async () => {
    const { service, runner } = build();
    await service.handle(request({ slot: null, now: new Date('2026-12-14T22:00:00Z') }));
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({ meal: { slot: 'DINNER' } });
  });

  it('monta a refeição com as quantidades e os totais calculados pela tabela', async () => {
    const { service, foods, runner } = build();
    const reply = await service.handle(request());
    expect(foods.estimate).toHaveBeenCalledWith(USER, SUGGESTION.meal.items);
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      pantry: 'macarrão parafuso e nuggets',
      meal: { slot: 'DINNER', targetKcal: 500, targetProteinG: 30 },
      day: { laterMeals: [], consumedKcal: 1_491 },
    });
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toMatch(/^Dá para montar um jantar/);
    expect(reply.reply).toMatch(/- 100 g de nuggets de frango empanado/);
    expect(reply.reply).toMatch(/≈ 500 kcal · 22 g de proteína/);
  });

  it('pergunta o que tem em casa quando a IA precisa saber', async () => {
    const ask = { action: 'ASK_PANTRY', reply: 'O que você tem aí?', meal: null };
    const { service, foods } = build({ runs: [ask] });
    expect(await service.handle(request({ pantry: null }))).toEqual({
      status: 'ASKED',
      reply: 'O que você tem aí?',
    });
    expect(foods.estimate).not.toHaveBeenCalled();
  });

  it('energia longe da meta pede um ajuste antes de responder', async () => {
    const { service, runner } = build({
      runs: [SUGGESTION, SUGGESTION],
      estimates: [estimated(900), estimated(520)],
    });
    const reply = await service.handle(request());
    expect(runner.run.mock.calls[1]?.[1]).toMatchObject({
      previousIssue: expect.stringMatching(/900 kcal e a meta é 500 kcal/),
    });
    expect(reply.reply).toMatch(/≈ 520 kcal/);
  });

  it('alimento que a tabela não fecha não apaga a orientação (achado de 2026-12-14)', async () => {
    const { service, runner, logger } = build({
      runs: [SUGGESTION, SUGGESTION],
      estimates: [estimated(480, 1), estimated(480, 1)],
    });
    const reply = await service.handle(request());
    expect(runner.run.mock.calls[1]?.[1]).toMatchObject({
      previousIssue: expect.stringMatching(/não reconheceu/),
    });
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toMatch(/^Dá para montar um jantar/);
    expect(reply.reply).toMatch(/- 150 g de macarrão de trigo cozido/);
    expect(reply.reply).toContain(MEAL_SUGGESTION_UNCOUNTED_NOTE);
    expect(reply.reply).not.toContain(MEAL_SUGGESTION_FAILED_MESSAGE);
    expect(logger.warn).toHaveBeenCalledWith({ userId: USER }, expect.any(String));
  });

  it('se a segunda tentativa falha, entrega a primeira orientação', async () => {
    const { service } = build({
      runs: [SUGGESTION, new AgentTaskError('nutrition.adapt_meal', [], [])],
      estimates: [estimated(480, 1)],
    });
    const reply = await service.handle(request());
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toContain(MEAL_SUGGESTION_UNCOUNTED_NOTE);
  });

  it('sem nenhuma orientação válida, pede o alimento e a quantidade', async () => {
    const { service } = build({ runs: [new AgentTaskError('nutrition.adapt_meal', [], [])] });
    expect(await service.handle(request())).toEqual({
      status: 'INFORMED',
      reply: MEAL_SUGGESTION_FAILED_MESSAGE,
    });
  });

  it('erro inesperado não é engolido', async () => {
    const { service } = build({ runs: [new Error('rede')] });
    await expect(service.handle(request())).rejects.toThrow('rede');
  });
});
