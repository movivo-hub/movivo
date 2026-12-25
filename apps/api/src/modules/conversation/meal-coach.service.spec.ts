import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
import { MealCoachService, type MealCoachRequest, type RecipeRequest } from './meal-coach.service';
import {
  MEAL_SUGGESTION_FAILED_MESSAGE,
  MEAL_SUGGESTION_UNCOUNTED_NOTE,
  NO_NUTRITION_PLAN_MESSAGE,
  RECIPE_CLOSE_ENOUGH_NOTE,
  RECIPE_FAILED_MESSAGE,
} from './messages';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-14T20:49:00Z');
const DAYS = { energyKcal: { min: 1_900, max: 2_100 }, carbsG: 240, fatG: 60 };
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
          totals: { energyKcal: 500, proteinG: 35, carbsG: 70, fatG: 12 },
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

function build(
  over: {
    plan?: unknown;
    runs?: unknown[];
    estimates?: unknown[];
    day?: unknown;
    quality?: 'legacy' | 'v2';
  } = {},
) {
  const foods = {
    activePlan: vi.fn().mockResolvedValue('plan' in over ? over.plan : PLAN),
    day: vi.fn().mockResolvedValue(over.day ?? DAY),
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
    byIds: vi.fn(async (ids: string[]) =>
      ids.filter((id) => id === 'arroz').map((id) => ({ id, category: 'Cereais e derivados' })),
    ),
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
    {
      current: async () => ({
        ...DEFAULT_BEHAVIOR_FLAGS,
        conversationQuality: over.quality ?? 'legacy',
      }),
    } as never,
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
  it('com a chave em v2, usa a variante sem teto de frases', async () => {
    const { service, runner } = build({ quality: 'v2' });

    await service.handle(request());

    const task = (runner.run.mock.calls[0] as unknown as [{ instructions: string }])[0];
    expect(task.instructions).not.toMatch(/3 a 5 frases/);
  });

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

  it('sem orientação válida, mas com opções no plano, traz as do plano', async () => {
    const { service } = build({ runs: [new AgentTaskError('nutrition.adapt_meal', [], [])] });
    const { status, reply } = await service.handle(request({ slot: 'LUNCH' }));
    expect(status).toBe('INFORMED');
    expect(reply).toContain('já servem para almoço:\n- 120 g de arroz branco cozido\n');
    expect(reply).toMatch(/me conta o que você tem aí/);
  });

  it('erro inesperado não é engolido', async () => {
    const { service } = build({ runs: [new Error('rede')] });
    await expect(service.handle(request())).rejects.toThrow('rede');
  });
});

const RECIPE = {
  action: 'RECIPE',
  reply: 'Dá para comer escondidinho no jantar, com patinho e o azeite na medida.',
  recipe: {
    title: 'Escondidinho de cabotiá com patinho',
    servings: 2,
    minutes: 40,
    ingredients: [
      { label: 'patinho moído cozido', grams: 80, side: false },
      { label: 'abóbora cabotiá cozida', grams: 250, side: false },
      { label: 'azeite de oliva', grams: 5, side: false },
    ],
    seasonings: ['sal', 'alho'],
    steps: ['Cozinhe a abóbora e amasse.', 'Refogue a carne, monte e leve ao forno.'],
  },
};
const portion = (energyKcal: number, proteinG: number, fatG: number, unmatchedItems = 0) => ({
  items: [],
  totals: { energyKcal, proteinG, carbsG: 40, fatG, unmatchedItems },
});
const recipeRequest = (over: Partial<RecipeRequest> = {}): RecipeRequest => ({
  userId: USER,
  text: 'Qual a receita do escondidinho cabotia',
  dish: 'escondidinho de cabotiá',
  slot: null,
  pantry: null,
  dietaryRestrictions: [],
  timezone: 'America/Sao_Paulo',
  now: new Date('2026-12-15T21:25:00Z'),
  ...over,
});

describe('MealCoachService · receita adaptada ao plano', () => {
  it('sem plano ativo avisa que a receita depende do plano', async () => {
    const { service, runner } = build({ plan: null, runs: [] });
    expect(await service.recipe(recipeRequest())).toEqual({
      status: 'INFORMED',
      reply: NO_NUTRITION_PLAN_MESSAGE,
    });
    expect(runner.run).not.toHaveBeenCalled();
  });

  it('mira a refeição do horário e entrega a receita com os totais da porção', async () => {
    const { service, foods, runner } = build({
      runs: [RECIPE],
      estimates: [portion(480, 30, 14)],
    });
    const reply = await service.recipe(recipeRequest());
    expect(runner.run.mock.calls[0]?.[0]).toMatchObject({ id: 'nutrition.recipe' });
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      dish: 'escondidinho de cabotiá',
      meal: {
        slot: 'DINNER',
        label: 'Jantar',
        target: { energyKcal: 500, proteinG: 30, carbsG: 60, fatG: 15 },
      },
      day: { consumedKcal: 1_491 },
      previousIssue: null,
    });
    expect(foods.estimate).toHaveBeenCalledWith(USER, [
      { label: 'patinho moído cozido', grams: 80 },
      { label: 'abóbora cabotiá cozida', grams: 250 },
      { label: 'azeite de oliva', grams: 5 },
    ]);
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toMatch(/^Dá para comer escondidinho/);
    expect(reply.reply).toContain('- 160 g de patinho moído cozido');
    expect(reply.reply).toContain('Cada porção: ≈ 480 kcal · 30 g de proteína');
    expect(reply.reply).not.toContain(RECIPE_CLOSE_ENOUGH_NOTE);
  });

  it('usa as opções da refeição pedida como referência', async () => {
    const { service, runner } = build({ runs: [RECIPE], estimates: [portion(500, 35, 12)] });
    await service.recipe(recipeRequest({ slot: 'LUNCH' }));
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      meal: {
        slot: 'LUNCH',
        options: [{ title: 'Opção 1', items: [{ name: 'arroz branco cozido', grams: 120 }] }],
      },
    });
  });

  it('dia sem metas calculadas segue com a meta zerada, sem travar a receita', async () => {
    const { service, runner } = build({
      runs: [RECIPE],
      estimates: [portion(480, 30, 14)],
      day: { ...DAY, targets: null },
    });
    await service.recipe(recipeRequest());
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      day: { targetEnergyMinKcal: 0, targetEnergyMaxKcal: 0, targetProteinG: 0 },
    });
  });

  it('pergunta quando não dá para saber o prato', async () => {
    const ask = { action: 'ASK', reply: 'Que prato você quer fazer?', recipe: null };
    const { service, foods } = build({ runs: [ask] });
    expect(await service.recipe(recipeRequest({ dish: null }))).toEqual({
      status: 'ASKED',
      reply: 'Que prato você quer fazer?',
    });
    expect(foods.estimate).not.toHaveBeenCalled();
  });

  it('ingrediente sem correspondência e porção longe do alvo voltam para ajuste; entrega a mais perto', async () => {
    const { service, runner, logger } = build({
      runs: [RECIPE, RECIPE, RECIPE],
      estimates: [portion(480, 30, 14, 1), portion(820, 58, 52), portion(670, 44, 42)],
    });
    const reply = await service.recipe(recipeRequest());
    expect(runner.run.mock.calls[1]?.[1]).toMatchObject({
      previousIssue: expect.stringMatching(/1 ingrediente\(s\) sem correspondência/),
    });
    expect(runner.run.mock.calls[2]?.[1]).toMatchObject({
      previousIssue: expect.stringMatching(
        /por porção deu 820 kcal .* o alvo de jantar é 500 kcal .*energia acima do alvo/,
      ),
    });
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toContain('Cada porção: ≈ 670 kcal');
    expect(reply.reply).toContain(RECIPE_CLOSE_ENOUGH_NOTE);
    expect(logger.warn).toHaveBeenCalledWith(
      { userId: USER },
      'receita entregue fora da faixa da refeição',
    );
  });

  it('se a correção falha, entrega a versão que já tinha', async () => {
    const { service } = build({
      runs: [RECIPE, new AgentTaskError('nutrition.recipe', [], [])],
      estimates: [portion(700, 40, 30)],
    });
    const reply = await service.recipe(recipeRequest());
    expect(reply.status).toBe('ANSWERED');
    expect(reply.reply).toContain('Cada porção: ≈ 700 kcal');
  });

  it('mantém a melhor tentativa quando a seguinte fica mais longe', async () => {
    const { service } = build({
      runs: [RECIPE, RECIPE, RECIPE],
      estimates: [portion(650, 40, 30), portion(900, 40, 60), portion(950, 40, 70)],
    });
    expect((await service.recipe(recipeRequest())).reply).toContain('Cada porção: ≈ 650 kcal');
  });

  it('sem nenhuma receita válida, pede o prato e a refeição', async () => {
    const { service } = build({ runs: [new AgentTaskError('nutrition.recipe', [], [])] });
    expect(await service.recipe(recipeRequest())).toEqual({
      status: 'INFORMED',
      reply: RECIPE_FAILED_MESSAGE,
    });
  });

  it('só ingredientes sem correspondência em todas as tentativas também pede o prato', async () => {
    const { service } = build({
      runs: [RECIPE, RECIPE, RECIPE],
      estimates: [portion(480, 30, 14, 1), portion(480, 30, 14, 1), portion(480, 30, 14, 2)],
    });
    expect((await service.recipe(recipeRequest())).reply).toBe(RECIPE_FAILED_MESSAGE);
  });

  it('erro inesperado na receita não é engolido', async () => {
    const { service } = build({ runs: [new Error('rede')] });
    await expect(service.recipe(recipeRequest())).rejects.toThrow('rede');
  });
});

describe('MealCoachService · lista de compras', () => {
  const WEEK = { days: 7, everyOption: false };

  it('faz a conta com o cardápio ativo e a seção de cada alimento', async () => {
    const { service } = build({
      plan: {
        ...PLAN,
        meals: [
          {
            slot: 'LUNCH',
            options: [{ items: [{ foodId: 'arroz', name: 'Arroz branco cozido', grams: 100 }] }],
          },
          { slot: 'DINNER' },
        ],
      },
    });
    const list = await service.shoppingList(USER, WEEK);
    expect(list?.status).toBe('INFORMED');
    expect(list?.reply).toContain('*Grãos, pães e massas*\n- 300 g de arroz branco');
  });

  it('plano sem cardápio não gera lista, e sem plano diz que ainda não há', async () => {
    const { service } = build({ plan: { ...PLAN, meals: [{ slot: 'DINNER' }] } });
    expect(await service.shoppingList(USER, WEEK)).toBeNull();
    expect(await build({ plan: null }).service.shoppingList(USER, WEEK)).toEqual({
      status: 'INFORMED',
      reply: NO_NUTRITION_PLAN_MESSAGE,
    });
  });
});
