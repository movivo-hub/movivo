import { describe, expect, it, vi } from 'vitest';

import { FoodChatService, unmatchedLabels } from './food-chat.service';
import { MealTrailStore } from './meal-trail.store';
import { FOOD_CLARIFICATION_FALLBACK } from './messages';
import { RepeatedMealService } from './repeated-meal.service';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-11-11T18:00:00Z');
const MANGO = {
  foodItemId: '22222222-2222-4222-8222-222222222222',
  label: 'manga',
  grams: 200,
  portionSource: 'ESTIMATED' as const,
  matchedName: 'Manga, Haden, crua',
};
const TOTALS = {
  energyKcal: 128,
  proteinG: 1,
  carbsG: 34,
  fatG: 0,
  fiberG: 3,
  micros: {},
  unmatchedItems: 0,
};
const DAY = {
  firstName: 'Ana',
  today: '2026-11-11',
  date: '2026-11-11',
  dayType: 'REST',
  targets: null,
  logs: [
    { id: 'log-cafe', meal: 'BREAKFAST', items: [], totals: TOTALS, confirmed: true },
    { id: 'log-novo', meal: 'AFTERNOON_SNACK', items: [], totals: TOTALS, confirmed: true },
  ],
  totals: { energyKcal: 128, proteinG: 1, carbsG: 34, fatG: 0, fiberG: 3 },
  hasPlan: false,
};

function build(overrides: Record<string, unknown> = {}) {
  const store = new Map<string, string>();
  const redis = {
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    del: vi.fn(async (...keys: string[]) => keys.forEach((key) => store.delete(key))),
  };
  const foods = {
    activePlan: vi.fn().mockResolvedValue(null),
    day: vi.fn().mockResolvedValue(DAY),
    readText: vi.fn().mockResolvedValue({
      meal: 'AFTERNOON_SNACK',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    }),
    readPhoto: vi.fn(),
    draftsFromText: vi.fn().mockResolvedValue({
      drafts: [
        {
          logId: 'log-novo',
          meal: 'AFTERNOON_SNACK',
          items: [MANGO],
          totals: TOTALS,
          needsClarification: null,
          mealStated: true,
        },
      ],
      needsClarification: null,
    }),
    draftFromPhoto: vi.fn(),
    confirm: vi.fn().mockResolvedValue(undefined),
    find: vi.fn().mockResolvedValue(null),
    latestLog: vi.fn().mockResolvedValue(null),
    replaceItems: vi.fn().mockResolvedValue(TOTALS),
    remove: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
  const runner = { run: vi.fn().mockResolvedValue({ output: { comment: 'Boa escolha.' } }) };
  const state = { read: vi.fn().mockResolvedValue({ slices: { identity: {} }, version: 1 }) };
  const keys = { forUser: (_user: string, ...parts: string[]) => parts.join(':') };
  const open: Array<{ logId: string; choices: string[] }> = [];
  const questions = {
    open: vi.fn(async () => [...open]),
    push: vi.fn(async (_user: string, question: { logId: string; choices: string[] }) =>
      open.push(question),
    ),
    take: vi.fn(async (_user: string, logId: string) => {
      const index = open.findIndex((question) => question.logId === logId);
      return index < 0 ? null : (open.splice(index, 1)[0] ?? null);
    }),
  };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const trail = new MealTrailStore(redis as never, keys as never);
  const service = new FoodChatService(
    foods as never,
    runner as never,
    state as never,
    { render: vi.fn() } as never,
    {} as never,
    trail,
    questions as never,
    new RepeatedMealService(foods as never, questions as never, trail),
    queues as never,
    { setContext: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, foods, redis, store, questions, queues, open, runner, state };
}

describe('FoodChatService · consulta sem registro', () => {
  it('"quantas calorias tem uma manga?" responde os números e não grava nada', async () => {
    const { service, foods, store } = build();
    const reply = await service.queryText(USER, 'quantas calorias tem uma manga?', NOW);
    expect(reply.status).toBe('ANSWERED');
    expect(reply.messages[0]).toMatch(/Calorias: 128 kcal/);
    expect(reply.messages[0]).toMatch(/não registrei nada/);
    expect(foods.draftsFromText).not.toHaveBeenCalled();
    expect(foods.confirm).not.toHaveBeenCalled();
    expect(JSON.parse(store.get('meal-log:query') as string)).toEqual([
      { label: 'manga', grams: 200 },
    ]);
  });

  it('"comi" depois da consulta registra o que foi consultado e encerra a consulta', async () => {
    const { service, foods, store } = build();
    await service.queryText(USER, 'quantas calorias tem uma manga?', NOW);
    const reply = await service.logText(USER, 'comi', NOW);
    expect(foods.draftsFromText.mock.calls[0]?.[3]).toMatchObject({
      queried: [{ label: 'manga', grams: 200 }],
    });
    expect(foods.confirm).toHaveBeenCalledOnce();
    expect(reply.status).toBe('LOGGED');
    expect(reply.messages[0]).toMatch(/Registrei seu lanche da tarde/);
    expect(reply.messages[0]).toMatch(/Essa refeição teve:\nCalorias: 128 kcal/);
    expect(store.has('meal-log:query')).toBe(false);
  });

  it('foto com legenda de pergunta também é só consulta', async () => {
    const readPhoto = vi.fn().mockResolvedValue({
      meal: 'LUNCH',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    });
    const { service, foods } = build({ readPhoto });
    const reply = await service.queryPhoto(
      USER,
      { mediaType: 'image/jpeg', base64: 'AAAA' },
      'quantas calorias tem isso?',
      NOW,
    );
    expect(reply.status).toBe('ANSWERED');
    expect(reply.messages[0]).toMatch(/estimativa pela foto/);
    expect(foods.draftFromPhoto).not.toHaveBeenCalled();
    expect(foods.confirm).not.toHaveBeenCalled();
  });
});

describe('FoodChatService · correção de qualquer refeição', () => {
  const breakfast = {
    id: 'log-cafe',
    meal: 'BREAKFAST',
    loggedOn: '2026-11-11',
    items: [{ foodItemId: null, label: 'ovo', grams: 100, portionSource: 'ESTIMATED' }],
  };

  it('corrige a refeição que o aluno citou, mesmo não sendo a última', async () => {
    const latestLog = vi.fn().mockResolvedValue(breakfast);
    const readText = vi.fn().mockResolvedValue({
      meal: 'BREAKFAST',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    });
    const { service, foods, store } = build({ latestLog, readText });
    store.set('meal-log:last', 'log-almoco');
    const reply = await service.correct(
      USER,
      'no café da manhã foram 3 ovos',
      { meal: 'BREAKFAST' },
      NOW,
    );
    expect(latestLog).toHaveBeenCalledWith(USER, '2026-11-11', 'BREAKFAST');
    expect(foods.find).not.toHaveBeenCalled();
    expect(foods.readText.mock.calls[0]?.[3]).toMatchObject({
      previous: { meal: 'BREAKFAST', items: [{ label: 'ovo', grams: 100 }] },
    });
    expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-cafe', 'BREAKFAST', [
      expect.objectContaining({ label: 'manga' }),
    ]);
    expect(reply?.messages[0]).toMatch(/^Corrigido!/);
  });

  it('refeição citada sem registro: corrige o último do chat, nunca cria um segundo', async () => {
    const latestLog = vi.fn().mockResolvedValue(null);
    const find = vi.fn().mockResolvedValue({ ...breakfast, id: 'log-jantar', meal: 'DINNER' });
    const readText = vi.fn().mockResolvedValue({
      meal: 'LUNCH',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    });
    const { service, foods, store } = build({ latestLog, find, readText });
    store.set('meal-log:last', 'log-jantar');
    await service.correct(
      USER,
      'na verdade o almoço não tinha aquele molho',
      { meal: 'LUNCH' },
      NOW,
    );
    expect(foods.replaceItems.mock.calls[0]?.[1]).toBe('log-jantar');
    expect(foods.replaceItems.mock.calls[0]?.[2]).toBe('LUNCH');
  });

  it('refeição citada só para negar não leva o último registro para ela (achado de 2026-12-14)', async () => {
    const latestLog = vi.fn().mockResolvedValue(null);
    const find = vi.fn().mockResolvedValue({ ...breakfast, id: 'log-almoco', meal: 'LUNCH' });
    const readText = vi.fn().mockResolvedValue({
      meal: 'LUNCH',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    });
    const { service, foods, store } = build({ latestLog, find, readText });
    store.set('meal-log:last', 'log-almoco');
    await service.correct(
      USER,
      'Os bolos foram sobremesa. Não comi nada de lanche da tarde',
      { meal: 'AFTERNOON_SNACK' },
      NOW,
    );
    expect(foods.replaceItems.mock.calls[0]?.[1]).toBe('log-almoco');
    expect(foods.replaceItems.mock.calls[0]?.[2]).toBe('LUNCH');
  });

  it('sem citar a refeição, vale o último registro do chat', async () => {
    const find = vi.fn().mockResolvedValue({ ...breakfast, id: 'log-almoco', meal: 'LUNCH' });
    const { service, foods, store } = build({ find });
    store.set('meal-log:last', 'log-almoco');
    await service.correct(USER, 'na verdade foram 3 ovos', {}, NOW);
    expect(find).toHaveBeenCalledWith(USER, 'log-almoco');
    expect(foods.replaceItems.mock.calls[0]?.[1]).toBe('log-almoco');
  });

  it('refeição de ontem é procurada no dia anterior', async () => {
    const latestLog = vi
      .fn()
      .mockResolvedValue({ ...breakfast, meal: 'DINNER', loggedOn: '2026-11-10' });
    const { service, foods } = build({ latestLog });
    await service.correct(
      USER,
      'ontem no jantar foram 2',
      { meal: 'DINNER', yesterday: true },
      NOW,
    );
    expect(latestLog).toHaveBeenCalledWith(USER, '2026-11-10', 'DINNER');
    expect(foods.day).toHaveBeenLastCalledWith(USER, '2026-11-10', NOW);
  });

  it('"não comi isso, apaga" remove o registro', async () => {
    const latestLog = vi.fn().mockResolvedValue(breakfast);
    const readText = vi.fn().mockResolvedValue({
      meal: 'BREAKFAST',
      items: [],
      totals: TOTALS,
      needsClarification: null,
      discard: true,
    });
    const { service, foods } = build({ latestLog, readText });
    const reply = await service.correct(USER, 'apaga o café', { meal: 'BREAKFAST' }, NOW);
    expect(foods.remove).toHaveBeenCalledWith(USER, 'log-cafe');
    expect(foods.replaceItems).not.toHaveBeenCalled();
    expect(reply?.messages[0]).toMatch(/apaguei o registro do seu café da manhã/);

    foods.day.mockResolvedValue({
      ...DAY,
      targets: { energyKcal: { min: 1_700, max: 1_900 }, proteinG: 100 },
    });
    const withPlan = await service.correct(USER, 'apaga o café', { meal: 'BREAKFAST' }, NOW);
    expect(withPlan?.messages[0]).toContain('meta ~1.800');
  });

  it('sem registro para corrigir devolve nulo (quem chama trata como registro novo)', async () => {
    const { service } = build();
    expect(await service.correct(USER, 'no jantar foram 2', { meal: 'DINNER' }, NOW)).toBeNull();
  });
});

describe('itens fora da tabela', () => {
  it('só o que ficou sem número é listado; o estimado entra calado', () => {
    expect(
      unmatchedLabels([
        { foodItemId: MANGO.foodItemId, label: 'manga', grams: 1, portionSource: 'ESTIMATED' },
        {
          foodItemId: null,
          label: 'pizza',
          grams: 1,
          portionSource: 'ESTIMATED',
          estimatedPer100g: { energyKcal: 270, proteinG: 11, carbsG: 30, fatG: 11, fiberG: 2 },
        },
        { foodItemId: null, label: 'farofa da vó', grams: 1, portionSource: 'ESTIMATED' },
      ]),
    ).toEqual(['farofa da vó']);
  });
});

describe('FoodChatService · foto com estimativa implausível (achado de 2026-11-25)', () => {
  const PAO = {
    foodItemId: '33333333-3333-4333-8333-333333333333',
    label: 'pão de queijo',
    grams: 350,
    portionSource: 'ESTIMATED' as const,
    matchedName: 'Pão de queijo',
  };
  const SUGAR = { ...PAO, foodItemId: null, label: 'açúcar', grams: 100, matchedName: null };
  const HEAVY = { ...TOTALS, energyKcal: 2_444 };
  const photo = { mediaType: 'image/jpeg', base64: 'x' } as never;
  const draft = {
    logId: 'log-foto',
    meal: 'AFTERNOON_SNACK',
    items: [PAO, SUGAR],
    totals: HEAVY,
    mealStated: true,
  };

  it('2.444 kcal num lanche: pergunta antes de registrar', async () => {
    const { service, foods, store } = build({
      draftFromPhoto: vi.fn().mockResolvedValue({ ...draft, needsClarification: null }),
    });
    const reply = await service.logPhoto(USER, photo, 'lanche da tarde', NOW);
    expect(reply.status).toBe('ASKED');
    expect(reply.messages.join(' ')).toContain('2.444 kcal');
    expect(foods.confirm).not.toHaveBeenCalled();
    expect(store.get('meal-log:photo-check')).toBe('log-foto');
  });

  it('"sim" registra como estava', async () => {
    const { service, foods, store } = build({
      find: vi.fn().mockResolvedValue({
        id: 'log-foto',
        meal: 'AFTERNOON_SNACK',
        items: [PAO, SUGAR],
        loggedOn: '2026-11-11',
      }),
    });
    store.set('meal-log:photo-check', 'log-foto');
    const reply = await service.answerPhotoCheck(USER, 'sim, está certo', NOW);
    expect(reply?.status).toBe('LOGGED');
    expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-foto', expect.anything());
    expect(store.has('meal-log:photo-check')).toBe(false);
  });

  it('a correção das quantidades entra no lugar da estimativa', async () => {
    const { service, foods, store } = build({
      find: vi.fn().mockResolvedValue({
        id: 'log-foto',
        meal: 'AFTERNOON_SNACK',
        items: [PAO, SUGAR],
        loggedOn: '2026-11-11',
      }),
      readText: vi.fn().mockResolvedValue({
        meal: 'AFTERNOON_SNACK',
        items: [{ ...PAO, grams: 60 }],
        totals: TOTALS,
        needsClarification: null,
        discard: false,
      }),
    });
    store.set('meal-log:photo-check', 'log-foto');
    await service.answerPhotoCheck(USER, 'foram 2 pães de queijo e café sem açúcar', NOW);
    const [, , confirmed] = foods.confirm.mock.calls[0] ?? [];
    expect((confirmed as { items: { grams: number }[] }).items[0]?.grams).toBe(60);
  });

  it('sem conferência pendente, não intercepta nada', async () => {
    const { service } = build();
    expect(await service.answerPhotoCheck(USER, 'sim', NOW)).toBeNull();
  });
});

describe('FoodChatService · a refeição vem do aluno (achado de 2026-12-14)', () => {
  const PLAN = {
    meals: [
      { slot: 'BREAKFAST' },
      { slot: 'LUNCH' },
      { slot: 'AFTERNOON_SNACK' },
      { slot: 'DINNER' },
    ],
  };
  const RICE = { ...MANGO, label: 'arroz branco cozido', grams: 190 };
  const unstated = (logId: string) => ({
    logId,
    meal: 'LUNCH',
    items: [RICE],
    totals: TOTALS,
    needsClarification: null,
    mealStated: false,
  });
  const photo = { mediaType: 'image/jpeg', base64: 'x' } as never;
  const stored = (over: Record<string, unknown> = {}) => ({
    id: 'log-foto',
    meal: 'LUNCH',
    items: [RICE],
    loggedOn: '2026-11-11',
    source: 'PHOTO',
    confirmed: false,
    energyKcal: 300,
    ...over,
  });

  it('foto sem legenda: pergunta entre as refeições do plano que faltam e marca o prazo de 2h', async () => {
    const { service, foods, questions, queues } = build({
      activePlan: vi.fn().mockResolvedValue(PLAN),
      draftFromPhoto: vi.fn().mockResolvedValue(unstated('log-foto')),
    });
    const reply = await service.logPhoto(USER, photo, null, NOW);
    expect(foods.draftFromPhoto.mock.calls[0]?.[2]).toEqual({});
    expect(reply.status).toBe('ASKED');
    expect(reply.messages).toHaveLength(1);
    expect(reply.messages[0]).toMatch(
      /^Anotei: arroz branco cozido\.\nQual refeição é essa\?\n1\. Almoço\n2\. Jantar\n3\. Café da manhã \(junto do que já registrei\)\n4\. Lanche da tarde \(junto/,
    );
    expect(reply.messages[0]).toMatch(/Me responde com o número ou o nome da refeição\./);
    expect(questions.push).toHaveBeenCalledWith(USER, {
      logId: 'log-foto',
      choices: ['LUNCH', 'DINNER', 'BREAKFAST', 'AFTERNOON_SNACK'],
    });
    expect(queues.enqueue).toHaveBeenCalledWith(
      'student-follow-up',
      'meal-answer-timeout',
      { kind: 'MEAL_ANSWER_TIMEOUT', userId: USER, logId: 'log-foto' },
      { jobId: 'meal-answer-timeout_log-foto', delay: 2 * 3_600_000 },
    );
    expect(foods.confirm).not.toHaveBeenCalled();
  });

  it('texto sem refeição também pergunta; o segundo espera a vez do primeiro', async () => {
    const draftsFromText = vi
      .fn()
      .mockResolvedValueOnce({ drafts: [unstated('log-1')], needsClarification: null })
      .mockResolvedValueOnce({ drafts: [unstated('log-2')], needsClarification: null });
    const { service, foods } = build({ draftsFromText });
    const first = await service.logText(USER, 'arroz com frango', NOW);
    expect(first.messages[0]).toMatch(/Qual refeição é essa\?\n1\. Lanche da manhã\n2\. Almoço/);
    const second = await service.logText(USER, 'um suco de laranja', NOW);
    expect(second.messages).toEqual([
      'Anotei também: arroz branco cozido. Assim que você me disser a refeição do registro anterior, eu pergunto a deste.',
    ]);
    expect(foods.draftsFromText.mock.calls[0]?.[3]).not.toHaveProperty('pendingMeal');
  });

  it('a resposta registra na refeição escolhida e já pergunta a próxima', async () => {
    const find = vi
      .fn()
      .mockImplementation(async (_u: string, id: string) =>
        stored({ id, source: 'TEXT', meal: 'LUNCH' }),
      );
    const { service, foods, open, store } = build({ find });
    open.push({ logId: 'log-1', choices: ['LUNCH', 'DINNER'] });
    open.push({ logId: 'log-2', choices: ['LUNCH', 'DINNER'] });
    const reply = await service.answerMealQuestion(USER, '2', NOW);
    expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-1', {
      meal: 'DINNER',
      items: [RICE],
    });
    expect(reply?.status).toBe('ASKED');
    expect(reply?.messages[0]).toMatch(/^Registrei seu jantar/);
    expect(reply?.messages.at(-1)).toMatch(/Qual refeição é essa\?\n1\. Almoço\n2\. Jantar/);
    expect(store.get('meal-log:just-logged')).toBe('log-1');
    expect(open.map((q) => q.logId)).toEqual(['log-2']);
  });

  it('a última resposta só registra', async () => {
    const { service, open } = build({
      find: vi.fn().mockResolvedValue(stored({ source: 'TEXT' })),
    });
    open.push({ logId: 'log-foto', choices: ['LUNCH'] });
    const reply = await service.answerMealQuestion(USER, 'almoço', NOW);
    expect(reply?.status).toBe('LOGGED');
    expect(reply?.messages).toHaveLength(1);
  });

  it('foto implausível respondida: guarda a refeição e confere as porções antes', async () => {
    const { service, foods, open, store } = build({
      find: vi.fn().mockResolvedValue(stored({ energyKcal: 5_000 })),
    });
    open.push({ logId: 'log-foto', choices: ['LUNCH', 'DINNER'] });
    const reply = await service.answerMealQuestion(USER, 'jantar', NOW);
    expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-foto', 'DINNER', [RICE]);
    expect(store.get('meal-log:photo-check')).toBe('log-foto');
    expect(reply?.messages[0]).toMatch(/seu jantar/);
    expect(foods.confirm).not.toHaveBeenCalled();
  });

  it('foto plausível respondida registra direto', async () => {
    const { service, foods, open } = build({ find: vi.fn().mockResolvedValue(stored()) });
    open.push({ logId: 'log-foto', choices: ['LUNCH'] });
    await service.answerMealQuestion(USER, '1', NOW);
    expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-foto', { meal: 'LUNCH', items: [RICE] });
  });

  it('o que não é resposta segue o caminho normal da conversa', async () => {
    const { service, open, questions } = build();
    expect(await service.answerMealQuestion(USER, 'almoço', NOW)).toBeNull();
    open.push({ logId: 'log-1', choices: ['LUNCH'] });
    expect(await service.answerMealQuestion(USER, 'posso comer pizza hoje?', NOW)).toBeNull();
    questions.take.mockResolvedValueOnce(null);
    expect(await service.answerMealQuestion(USER, 'almoço', NOW)).toBeNull();
  });

  it('registro que sumiu: só segue para a próxima pergunta, se houver', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(stored({ id: 'log-2' }))
      .mockResolvedValueOnce(stored({ confirmed: true }))
      .mockResolvedValueOnce(null);
    const { service, open } = build({ find });
    open.push({ logId: 'log-1', choices: ['LUNCH'] });
    open.push({ logId: 'log-2', choices: ['DINNER'] });
    const reply = await service.answerMealQuestion(USER, '1', NOW);
    expect(reply).toEqual({
      status: 'ASKED',
      messages: [expect.stringMatching(/Qual refeição é essa\?\n1\. Jantar/)],
    });
    expect(await service.answerMealQuestion(USER, '1', NOW)).toBeNull();
  });

  it('sem resposta em 2h: registra na refeição mais próxima do envio e avisa que dá para corrigir', async () => {
    const find = vi
      .fn()
      .mockResolvedValueOnce(stored({ meal: 'LUNCH' }))
      .mockResolvedValueOnce(stored({ id: 'log-2' }));
    const { service, foods, open } = build({ find });
    open.push({ logId: 'log-foto', choices: ['LUNCH', 'DINNER'] });
    open.push({ logId: 'log-2', choices: ['DINNER'] });
    const messages = await service.resolveUnanswered(USER, 'log-foto', NOW);
    expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-foto', { meal: 'LUNCH', items: [RICE] });
    expect(messages[0]).toBe(
      'Como não tive sua resposta, coloquei no almoço, pelo horário em que você mandou. Se foi outra refeição, é só me dizer que eu corrijo.',
    );
    expect(messages[1]).toMatch(/^Registrei seu almoço/);
    expect(messages.at(-1)).toMatch(/1\. Jantar/);
  });

  it('prazo de um registro que não está na frente não pergunta de novo', async () => {
    const { service, open } = build({ find: vi.fn().mockResolvedValue(stored({ id: 'log-2' })) });
    open.push({ logId: 'log-1', choices: ['LUNCH'] });
    open.push({ logId: 'log-2', choices: ['DINNER'] });
    const messages = await service.resolveUnanswered(USER, 'log-2', NOW);
    expect(messages).toHaveLength(2);
  });

  it('prazo de pergunta já respondida ou de registro já confirmado não manda nada', async () => {
    const { service, open } = build({
      find: vi.fn().mockResolvedValue(stored({ confirmed: true })),
    });
    expect(await service.resolveUnanswered(USER, 'log-foto', NOW)).toEqual([]);
    open.push({ logId: 'log-foto', choices: ['LUNCH'] });
    expect(await service.resolveUnanswered(USER, 'log-foto', NOW)).toEqual([]);
  });

  it('"comi isso" logo depois do registro não registra de novo', async () => {
    const { service, foods, store } = build({
      find: vi.fn().mockResolvedValue(stored({ confirmed: true })),
    });
    store.set('meal-log:just-logged', 'log-foto');
    const reply = await service.logText(USER, 'Eu comi isso', NOW);
    expect(reply).toEqual({
      status: 'LOGGED',
      messages: ['Isso já está registrado no almoço. Se faltou alguma coisa, é só me contar.'],
    });
    expect(foods.draftsFromText).not.toHaveBeenCalled();
  });

  it('"comi isso" com pergunta aberta repete a pergunta', async () => {
    const { service, open } = build({ find: vi.fn().mockResolvedValue(stored()) });
    open.push({ logId: 'log-foto', choices: ['LUNCH', 'DINNER'] });
    const reply = await service.logText(USER, 'comi isso', NOW);
    expect(reply.status).toBe('ASKED');
    expect(reply.messages[0]).toMatch(/Qual refeição é essa\?/);
  });

  it('um relato com duas refeições registra a dita e pergunta só a outra (achado de 2026-12-14)', async () => {
    const lunch = { ...unstated('log-almoco'), items: [RICE], mealStated: true };
    const afternoon = { ...unstated('log-tarde'), items: [MANGO] };
    const { service, foods, queues } = build({
      activePlan: vi.fn().mockResolvedValue(PLAN),
      draftsFromText: vi
        .fn()
        .mockResolvedValue({ drafts: [afternoon, lunch], needsClarification: null }),
    });
    const reply = await service.logText(
      USER,
      'comi dois pães com frango de tarde. O almoço foi asinha com arroz',
      NOW,
    );
    expect(foods.draftsFromText.mock.calls[0]?.[1]).toEqual({
      text: 'comi dois pães com frango de tarde. O almoço foi asinha com arroz',
    });
    expect(foods.draftsFromText.mock.calls[0]?.[3]).toMatchObject({ fallbackMeal: 'LUNCH' });
    expect(foods.confirm).toHaveBeenCalledOnce();
    expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-almoco', {
      meal: 'LUNCH',
      items: [expect.objectContaining({ label: 'arroz branco cozido' })],
    });
    expect(reply.status).toBe('ASKED');
    expect(reply.messages).toHaveLength(2);
    expect(reply.messages[0]).toMatch(/Registrei seu almoço/);
    expect(reply.messages[1]).toMatch(/Anotei: manga\.\nQual refeição é essa\?/);
    expect(queues.enqueue).toHaveBeenCalledOnce();
  });

  it('duas refeições ditas viram dois registros; só o último traz o dia e o comentário', async () => {
    const lunch = { ...unstated('log-almoco'), items: [RICE], mealStated: true };
    const snack = {
      ...unstated('log-tarde'),
      meal: 'AFTERNOON_SNACK',
      items: [MANGO],
      mealStated: true,
    };
    const { service, foods, store } = build({
      draftsFromText: vi
        .fn()
        .mockResolvedValue({ drafts: [lunch, snack], needsClarification: null }),
    });
    const reply = await service.logText(
      USER,
      'no almoço comi arroz e no lanche da tarde uma manga',
      NOW,
    );
    expect(foods.draftsFromText.mock.calls[0]?.[3]).not.toHaveProperty('fallbackMeal');
    expect(foods.confirm).toHaveBeenCalledTimes(2);
    expect(reply.status).toBe('LOGGED');
    expect(reply.messages[0]).toMatch(/Registrei seu almoço/);
    expect(reply.messages[0]).not.toMatch(/Hoje até agora|Boa escolha/);
    expect(reply.messages[1]).toMatch(/Registrei seu lanche da tarde/);
    expect(reply.messages[1]).toMatch(/Hoje até agora/);
    expect(reply.messages[1]).toMatch(/Boa escolha\./);
    expect(store.get('meal-log:last')).toBe('log-tarde');
  });

  it('relato sem nenhum alimento reconhecível devolve a pergunta do intérprete', async () => {
    const { service, foods } = build({
      draftsFromText: vi
        .fn()
        .mockResolvedValueOnce({ drafts: [], needsClarification: 'O que você comeu?' })
        .mockResolvedValueOnce({ drafts: [], needsClarification: null }),
    });
    expect(await service.logText(USER, 'comi bem', NOW)).toEqual({
      status: 'ASKED',
      messages: ['O que você comeu?'],
    });
    const fallback = await service.logText(USER, 'hum', NOW);
    expect(fallback.messages[0]).toBeTruthy();
    expect(foods.confirm).not.toHaveBeenCalled();
  });

  it('registro de ontem vai para o dia anterior e compara com a meta do plano', async () => {
    const targets = { energyKcal: { min: 1_700, max: 1_900 }, proteinG: 85, waterMl: 2_000 };
    const day = vi.fn().mockResolvedValue({ ...DAY, targets });
    const dinner = { ...unstated('log-ontem'), meal: 'DINNER', mealStated: true };
    const { service, foods, runner } = build({
      day,
      activePlan: vi
        .fn()
        .mockResolvedValue({ meals: [{ slot: 'DINNER', energyShare: 0.3, proteinG: 30 }] }),
      draftsFromText: vi.fn().mockResolvedValue({ drafts: [dinner], needsClarification: null }),
    });
    await service.logText(USER, 'ontem no jantar comi arroz', NOW);
    expect(foods.draftsFromText.mock.calls[0]?.[3]).toMatchObject({
      yesterday: true,
      fallbackMeal: 'DINNER',
    });
    expect(day).toHaveBeenCalledWith(USER, '2026-11-10', NOW);
    expect(runner.run.mock.calls[0]?.[1]).toMatchObject({
      planned: { energyKcal: 540, proteinG: 30 },
      dayTargets: { energyMinKcal: 1_700, energyMaxKcal: 1_900, proteinG: 85 },
    });
  });

  it('"comi isso" sem nada recente segue para o intérprete', async () => {
    const { service, foods } = build();
    await service.logText(USER, 'comi isso', NOW);
    expect(foods.draftsFromText).toHaveBeenCalled();
  });

  it('a pergunta aberta aparece para a conversa', async () => {
    const { service, open } = build();
    expect(await service.hasOpenQuestion(USER)).toBe(false);
    open.push({ logId: 'log-1', choices: ['LUNCH'] });
    expect(await service.hasOpenQuestion(USER)).toBe(true);
  });

  it('foto com pergunta: descreve os alimentos sem gravar nada', async () => {
    const readPhoto = vi
      .fn()
      .mockResolvedValueOnce({ meal: null, items: [RICE], totals: TOTALS })
      .mockResolvedValueOnce(null);
    const { service, foods } = build({ readPhoto });
    expect(await service.describePhoto(USER, photo, 'posso comer isso?', NOW)).toEqual([
      'arroz branco cozido (cerca de 190 g)',
    ]);
    expect(foods.readPhoto).toHaveBeenCalledWith(
      USER,
      photo,
      { caption: 'posso comer isso?' },
      NOW,
    );
    expect(await service.describePhoto(USER, photo, null, NOW)).toEqual([]);
    expect(foods.readPhoto).toHaveBeenLastCalledWith(USER, photo, {}, NOW);
    expect(foods.draftFromPhoto).not.toHaveBeenCalled();
  });

  it('correção sem refeição nova mantém a refeição do registro', async () => {
    const find = vi.fn().mockResolvedValue({ ...stored({ confirmed: true }), meal: 'DINNER' });
    const readText = vi.fn().mockResolvedValue({
      meal: null,
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      discard: false,
    });
    const { service, foods, store } = build({ find, readText });
    store.set('meal-log:last', 'log-foto');
    await service.correct(USER, 'na verdade foram 2', {}, NOW);
    expect(foods.replaceItems.mock.calls[0]?.[2]).toBe('DINNER');
  });
});

describe('FoodChatService · só os fatos', () => {
  it('registra e corrige sem pedir comentário a outro modelo', async () => {
    const { service, foods, runner } = build();
    const logged = await service.logText(USER, 'comi uma manga', NOW, { factsOnly: true });
    expect(logged.status).toBe('LOGGED');
    foods.latestLog.mockResolvedValue({
      id: 'log-novo',
      meal: 'AFTERNOON_SNACK',
      items: [{ ...MANGO, grams: 100 }],
      loggedOn: '2026-11-11',
    });
    const corrected = await service.correct(USER, 'foram duas', {}, NOW, { factsOnly: true });
    expect(corrected?.messages[0]).toContain('Corrigido!');
    expect(runner.run).not.toHaveBeenCalled();
    await service.logText(USER, 'comi uma manga', NOW);
    expect(runner.run).toHaveBeenCalledTimes(1);
  });

  it('alimento a que ele tem alergia vai também como alerta à parte', async () => {
    const { service, state } = build();
    state.read.mockResolvedValue({
      slices: {
        identity: {},
        safety: { healthRecords: [{ kind: 'FOOD_ALLERGY', summary: 'manga (grave)' }] },
      },
      version: 1,
    });
    const logged = await service.logText(USER, 'comi uma manga', NOW, { factsOnly: true });
    expect(logged.alerts).toHaveLength(1);
    expect(logged.messages).toHaveLength(2);
    expect(logged.messages[0]).toBe(logged.alerts?.[0]);
  });
});

describe('FoodChatService · a mesma refeição contada de novo (achado de 2026-12-20)', () => {
  const NUTS = { ...MANGO, foodItemId: null, label: 'castanha de caju', grams: 20 };
  const YOGURT = { ...MANGO, foodItemId: null, label: 'iogurte de morango', grams: 120 };
  const JUICE = { ...MANGO, foodItemId: null, label: 'suco de laranja', grams: 250 };
  const photo = { mediaType: 'image/jpeg', base64: 'x' } as never;
  const plain = ({
    matchedName: _matched,
    ...item
  }: Omit<typeof MANGO, 'foodItemId'> & { foodItemId: string | null }) => item;
  const log = (over: Record<string, unknown> = {}) => ({
    id: 'log-lanche',
    meal: 'AFTERNOON_SNACK',
    items: [NUTS, YOGURT].map(plain),
    loggedOn: '2026-11-11',
    source: 'TEXT',
    confirmed: true,
    energyKcal: 200,
    totals: TOTALS,
    ...over,
  });
  const draft = (over: Record<string, unknown> = {}) => ({
    logId: 'log-rascunho',
    meal: 'AFTERNOON_SNACK',
    items: [NUTS, YOGURT],
    totals: TOTALS,
    needsClarification: null,
    mealStated: true,
    ...over,
  });
  const reading = (over: Record<string, unknown> = {}) => ({
    meal: null,
    items: [NUTS, YOGURT],
    totals: TOTALS,
    needsClarification: null,
    discard: false,
    repeated: false,
    ...over,
  });
  const readingOf = (over: Record<string, unknown> = {}) =>
    vi.fn().mockResolvedValue(reading(over));
  const draftsOf = (over: Record<string, unknown> = {}) =>
    vi.fn().mockResolvedValue({ drafts: [draft(over)], needsClarification: null });
  const findOf = (...logs: ReturnType<typeof log>[]) =>
    vi.fn(async (_user: string, id: string) => logs.find((entry) => entry.id === id) ?? null);
  const dayOf = (...logs: ReturnType<typeof log>[]) => vi.fn().mockResolvedValue({ ...DAY, logs });

  describe('texto', () => {
    it('refeição já registrada com os mesmos alimentos é atualizada, sem um segundo registro', async () => {
      const { service, foods } = build({
        draftsFromText: draftsOf(),
        day: dayOf(log()),
        readText: readingOf({ items: [{ ...NUTS, grams: 30 }, YOGURT] }),
      });
      const reply = await service.logText(USER, 'lanche da tarde: 30 g de castanha e iogurte', NOW);
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-rascunho');
      expect(foods.confirm).not.toHaveBeenCalled();
      expect(foods.replaceItems.mock.calls[0]?.slice(0, 3)).toEqual([
        USER,
        'log-lanche',
        'AFTERNOON_SNACK',
      ]);
      expect(reply.messages[0]).toMatch(/^Corrigido! Registrei seu lanche da tarde/);
    });

    it('a mesma mensagem mandada de novo só confirma o registro', async () => {
      const { service, foods } = build({
        draftsFromText: draftsOf(),
        day: dayOf(log()),
        readText: readingOf(),
      });
      const reply = await service.logText(USER, 'lanche da tarde: castanha e iogurte', NOW);
      expect(foods.replaceItems).not.toHaveBeenCalled();
      expect(reply).toEqual({
        status: 'LOGGED',
        messages: [
          'Isso já está registrado no lanche da tarde. Se faltou alguma coisa, é só me contar.',
        ],
      });
    });

    it('nome de alimento solto logo depois de um registro parecido corrige o registro', async () => {
      const natural = log({
        items: [
          { ...plain(YOGURT), label: 'iogurte natural' },
          { ...plain(YOGURT), label: 'morango cru' },
        ],
      });
      const { service, foods, store, questions } = build({
        draftsFromText: draftsOf({ meal: 'DINNER', mealStated: false, items: [YOGURT] }),
        find: findOf(natural),
        readText: readingOf({ items: [YOGURT] }),
      });
      store.set('meal-log:just-logged', 'log-lanche');
      const reply = await service.logText(USER, 'iogurte de morango', NOW);
      expect(questions.push).not.toHaveBeenCalled();
      expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-lanche', 'AFTERNOON_SNACK', [
        plain(YOGURT),
      ]);
      expect(reply.messages[0]).toMatch(/^Corrigido!/);
    });

    it('"mais um" é outra porção; o de ontem não se mistura com o de hoje', async () => {
      const more = build({ draftsFromText: draftsOf(), day: dayOf(log()) });
      await more.service.logText(USER, 'comi mais um iogurte com castanha no lanche da tarde', NOW);
      expect(more.foods.confirm).toHaveBeenCalledOnce();
      const other = build({ draftsFromText: draftsOf({ mealStated: false }), find: findOf(log()) });
      other.store.set('meal-log:just-logged', 'log-lanche');
      await other.service.logText(USER, 'ontem comi castanha e iogurte', NOW);
      expect(other.questions.push).toHaveBeenCalledOnce();
    });

    it('fecha a pergunta da foto da mesma refeição e pergunta a próxima da fila', async () => {
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const waiting = log({ id: 'log-espera', confirmed: false, items: [plain(MANGO)] });
      const { service, foods, open } = build({
        draftsFromText: draftsOf(),
        find: findOf(seen, waiting),
        day: dayOf(),
      });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      open.push({ logId: 'log-espera', choices: ['DINNER'] });
      const reply = await service.logText(USER, 'lanche da tarde: castanha e iogurte', NOW);
      expect(foods.confirm).toHaveBeenCalledOnce();
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
      expect(open.map((question) => question.logId)).toEqual(['log-espera']);
      expect(reply.status).toBe('ASKED');
      expect(reply.messages.at(-1)).toMatch(/^Anotei: manga\.\nQual refeição é essa\?/);
    });

    it('pergunta sobre o que só apareceu na foto; o que quase não pesa fica de fora', async () => {
      const seen = log({
        id: 'log-foto',
        confirmed: false,
        source: 'PHOTO',
        items: [NUTS, YOGURT, JUICE].map(plain),
      });
      const { service, foods, open, store } = build({
        draftsFromText: draftsOf(),
        find: findOf(seen),
        day: dayOf(),
      });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      const reply = await service.logText(USER, 'lanche da tarde: castanha e iogurte', NOW);
      expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-foto', 'AFTERNOON_SNACK', [
        plain(JUICE),
      ]);
      expect(reply.messages.at(-1)).toMatch(/Nela vi também:\n- 250 g de suco de laranja/);
      expect(store.get('meal-log:photo-check')).toBe('log-foto');

      const light = build({
        draftsFromText: draftsOf(),
        find: findOf(seen),
        day: dayOf(),
        replaceItems: vi.fn().mockResolvedValue({ ...TOTALS, energyKcal: 9 }),
      });
      light.open.push({ logId: 'log-foto', choices: ['DINNER'] });
      const quiet = await light.service.logText(USER, 'lanche da tarde: castanha e iogurte', NOW);
      expect(quiet.status).toBe('LOGGED');
      expect(light.foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
    });

    it('não mexe em foto de outra comida, em registro pronto nem em pergunta de texto', async () => {
      const other = log({
        id: 'log-foto',
        confirmed: false,
        source: 'PHOTO',
        items: [plain(JUICE)],
      });
      const text = log({ id: 'log-texto', confirmed: false });
      const { service, foods, open, questions } = build({
        draftsFromText: draftsOf(),
        find: findOf(other, text, log({ id: 'log-pronto', source: 'PHOTO' })),
        day: dayOf(),
      });
      for (const logId of ['log-foto', 'log-texto', 'log-pronto', 'log-sumiu']) {
        open.push({ logId, choices: ['DINNER'] });
      }
      const reply = await service.logText(USER, 'lanche da tarde: castanha e iogurte', NOW);
      expect(reply.status).toBe('LOGGED');
      expect(questions.take).not.toHaveBeenCalled();
      expect(foods.remove).not.toHaveBeenCalled();
    });

    it('sem dizer a refeição, completa a pergunta da foto em vez de abrir outra', async () => {
      const seen = log({
        id: 'log-foto',
        confirmed: false,
        source: 'PHOTO',
        items: [YOGURT, JUICE].map(plain),
      });
      const { service, foods, open, questions } = build({
        draftsFromText: draftsOf({ mealStated: false }),
        find: findOf(seen),
        day: dayOf(),
      });
      open.push({ logId: 'log-foto', choices: ['AFTERNOON_SNACK', 'DINNER'] });
      const reply = await service.logText(USER, '20 g de castanha e 120 g de iogurte', NOW);
      expect(foods.replaceItems).toHaveBeenCalledWith(
        USER,
        'log-foto',
        'AFTERNOON_SNACK',
        [NUTS, YOGURT, JUICE].map(plain),
      );
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-rascunho');
      expect(questions.push).not.toHaveBeenCalled();
      expect(reply.messages).toEqual([expect.stringMatching(/Qual refeição é essa\?\n1\. Lanche/)]);
    });

    it('pergunta que some no meio não manda balão vazio', async () => {
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const { service, questions } = build({
        draftsFromText: draftsOf({ mealStated: false }),
        find: findOf(seen),
        day: dayOf(),
      });
      questions.open.mockResolvedValueOnce([{ logId: 'log-foto', choices: ['DINNER'] }]);
      const reply = await service.logText(USER, 'castanha e iogurte', NOW);
      expect(reply.messages).toEqual([]);
    });
  });

  describe('foto', () => {
    const photoDraft = (over: Record<string, unknown> = {}) =>
      vi.fn().mockResolvedValue(draft({ logId: 'log-foto', mealStated: false, ...over }));

    it('depois do texto da mesma refeição não vira outro registro', async () => {
      const { service, foods, store, questions } = build({
        draftFromPhoto: photoDraft(),
        find: findOf(log()),
      });
      store.set('meal-log:just-logged', 'log-lanche');
      const reply = await service.logPhoto(USER, photo, null, NOW);
      expect(reply).toEqual({
        status: 'LOGGED',
        messages: [expect.stringMatching(/^Essa foto é do lanche da tarde que você já me contou/)],
      });
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
      expect(questions.push).not.toHaveBeenCalled();
    });

    it('com algo a mais, pergunta se entra; "sim" registra só o que faltava', async () => {
      const extras = log({ id: 'log-foto', confirmed: false, items: [plain(JUICE)] });
      const { service, foods, store } = build({
        draftFromPhoto: photoDraft({ items: [NUTS, YOGURT, JUICE] }),
        find: findOf(log(), extras),
      });
      store.set('meal-log:just-logged', 'log-lanche');
      const asked = await service.logPhoto(USER, photo, null, NOW);
      expect(asked.status).toBe('ASKED');
      expect(asked.messages[0]).toMatch(/suco de laranja/);
      const answered = await service.answerPhotoCheck(USER, 'comi sim', NOW);
      expect(answered?.status).toBe('LOGGED');
      expect(foods.confirm).toHaveBeenCalledWith(USER, 'log-foto', {
        meal: 'AFTERNOON_SNACK',
        items: [plain(JUICE)],
      });
    });

    it('de outra refeição ou de outra porção segue como registro novo', async () => {
      const dinner = build({
        draftFromPhoto: photoDraft({ meal: 'DINNER', mealStated: true }),
        find: findOf(log()),
      });
      dinner.store.set('meal-log:just-logged', 'log-lanche');
      await dinner.service.logPhoto(USER, photo, 'jantar', NOW);
      expect(dinner.foods.confirm).toHaveBeenCalledOnce();
      const more = build({ draftFromPhoto: photoDraft(), find: findOf(log()) });
      more.store.set('meal-log:just-logged', 'log-lanche');
      const reply = await more.service.logPhoto(USER, photo, 'comi outro', NOW);
      expect(reply.messages[0]).toMatch(/Qual refeição é essa\?/);
    });

    it('segunda foto do mesmo prato entra na pergunta que já está aberta', async () => {
      const first = log({
        id: 'log-1',
        confirmed: false,
        source: 'PHOTO',
        items: [plain(YOGURT)],
      });
      const { service, foods, open } = build({
        draftFromPhoto: photoDraft({ items: [{ ...YOGURT, grams: 300 }, JUICE] }),
        find: findOf(first),
      });
      open.push({ logId: 'log-1', choices: ['DINNER'] });
      await service.logPhoto(USER, photo, null, NOW);
      expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-1', 'AFTERNOON_SNACK', [
        plain(YOGURT),
        plain(JUICE),
      ]);
    });

    it('sem comida legível, descarta o rascunho e pergunta', async () => {
      const { service, foods } = build({ draftFromPhoto: photoDraft({ items: [] }) });
      expect((await service.logPhoto(USER, photo, null, NOW)).status).toBe('ASKED');
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
    });

    it('respondida com uma refeição que já tem esses alimentos não soma de novo', async () => {
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const { service, foods, open } = build({ find: findOf(seen), day: dayOf(log()) });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      const reply = await service.answerMealQuestion(
        USER,
        'Lanche da tarde não tem nas opções',
        NOW,
      );
      expect(reply?.messages[0]).toMatch(/^Essa foto é do lanche da tarde que você já me contou/);
      expect(foods.confirm).not.toHaveBeenCalled();
    });

    it('sem resposta, cai fora calada se a refeição daquela hora já tem esses alimentos', async () => {
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const { service, foods, open } = build({ find: findOf(seen), day: dayOf(log()) });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      expect(await service.resolveUnanswered(USER, 'log-foto', NOW)).toEqual([]);
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
      expect(foods.confirm).not.toHaveBeenCalled();
    });
  });

  describe('conferência da foto', () => {
    const waiting = () => {
      const built = build({
        find: findOf(log({ id: 'log-foto', confirmed: false, items: [plain(JUICE)] })),
        readText: readingOf({ items: [{ ...JUICE, grams: 100 }] }),
      });
      built.store.set('meal-log:photo-check', 'log-foto');
      return built;
    };

    it('"não" deixa de fora', async () => {
      for (const text of ['não', 'Não, obrigada', 'comi não']) {
        const { service, foods, store } = waiting();
        const reply = await service.answerPhotoCheck(USER, text, NOW);
        expect(reply?.messages[0]).toMatch(/deixei isso de fora/);
        expect(foods.remove).toHaveBeenCalledWith(USER, 'log-foto');
        expect(store.has('meal-log:photo-check')).toBe(false);
      }
    });

    it('"sim, mas só" lê a resposta; outro assunto não é resposta e não registra nada', async () => {
      const partly = waiting();
      await partly.service.answerPhotoCheck(USER, 'sim, mas só metade do suco', NOW);
      expect(partly.foods.confirm).toHaveBeenCalledWith(USER, 'log-foto', {
        meal: 'AFTERNOON_SNACK',
        items: [{ ...plain(JUICE), grams: 100 }],
      });
      const amount = waiting();
      expect((await amount.service.answerPhotoCheck(USER, 'foram 100 ml', NOW))?.status).toBe(
        'LOGGED',
      );
      const other = waiting();
      expect(
        await other.service.answerPhotoCheck(USER, 'qual é o meu treino de hoje?', NOW),
      ).toBeNull();
      expect(other.foods.readText).not.toHaveBeenCalled();
      expect(other.store.has('meal-log:photo-check')).toBe(true);
    });

    it('rascunho que sumiu encerra a conferência; resposta sem alimento segue a conversa', async () => {
      const gone = build();
      gone.store.set('meal-log:photo-check', 'log-foto');
      expect(await gone.service.answerPhotoCheck(USER, 'sim', NOW)).toBeNull();
      expect(gone.store.has('meal-log:photo-check')).toBe(false);
      const empty = waiting();
      empty.foods.readText.mockResolvedValue(reading({ items: [] }));
      expect(await empty.service.answerPhotoCheck(USER, 'que suco é esse?', NOW)).toBeNull();
    });
  });

  describe('correção', () => {
    it('que não muda nada mostra o registro e pergunta, sem dizer "Corrigido!"', async () => {
      const { service, foods } = build({
        latestLog: vi.fn().mockResolvedValue(log()),
        readText: readingOf(),
        day: dayOf(log()),
      });
      const reply = await service.correct(USER, 'não está certo', {}, NOW);
      expect(reply?.status).toBe('ASKED');
      expect(reply?.messages[0]).toMatch(/^Seu lanche da tarde está registrado assim:/);
      expect(foods.replaceItems).not.toHaveBeenCalled();
    });

    it('"isso" depois do registro só confirma, sem ler de novo', async () => {
      const { service, foods } = build({ latestLog: vi.fn().mockResolvedValue(log()) });
      const reply = await service.correct(USER, 'Isso', {}, NOW);
      expect(reply?.messages[0]).toMatch(/^Isso já está registrado no lanche da tarde/);
      expect(foods.readText).not.toHaveBeenCalled();
    });

    it('levar o registro para a refeição que já tem os mesmos alimentos deixa um só', async () => {
      const dinner = log({ id: 'log-foto', meal: 'DINNER' });
      const { service, foods } = build({
        latestLog: vi.fn().mockResolvedValue(dinner),
        readText: readingOf({ meal: 'AFTERNOON_SNACK' }),
        day: dayOf(dinner, log()),
      });
      const reply = await service.correct(
        USER,
        'castanha e iogurte foi o lanche da tarde',
        {},
        NOW,
      );
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-lanche');
      expect(foods.replaceItems.mock.calls[0]?.slice(1, 3)).toEqual([
        'log-foto',
        'AFTERNOON_SNACK',
      ]);
      expect(reply?.messages[0]).toBe(
        'Essa refeição estava contada duas vezes. Deixei um registro só.',
      );
      expect(reply?.messages[1]).toMatch(/^Corrigido! Registrei seu lanche da tarde/);
    });

    it('"você contou dois lanches" junta os dois e fica com as medidas que o aluno disse', async () => {
      const told = log({
        id: 'log-dito',
        items: [{ ...plain(YOGURT), grams: 160, portionSource: 'DECLARED' }],
      });
      const seen = log({ id: 'log-foto' });
      const { service, foods } = build({
        latestLog: vi.fn().mockResolvedValue(seen),
        readText: readingOf({ repeated: true }),
        day: dayOf(told, seen),
      });
      await service.correct(USER, 'você contou dois lanches, foi um só', {}, NOW);
      expect(foods.remove).toHaveBeenCalledWith(USER, 'log-dito');
      expect(foods.replaceItems).toHaveBeenCalledWith(
        USER,
        'log-foto',
        'AFTERNOON_SNACK',
        told.items,
      );
    });

    it('mudar a quantidade não apaga outra porção igual da mesma refeição', async () => {
      const second = log({ id: 'log-segunda' });
      const { service, foods } = build({
        latestLog: vi.fn().mockResolvedValue(second),
        readText: readingOf({ items: [{ ...NUTS, grams: 40 }, YOGURT] }),
        day: dayOf(log(), second),
      });
      await service.correct(USER, 'foram 40 g de castanha', {}, NOW);
      expect(foods.remove).not.toHaveBeenCalled();
      expect(foods.replaceItems.mock.calls[0]?.[1]).toBe('log-segunda');
    });

    it('fala da foto que espera a refeição, e não do último registro', async () => {
      const lunch = log({ id: 'log-almoco', meal: 'LUNCH', items: [plain(MANGO)] });
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const { service, foods, open } = build({
        latestLog: vi.fn().mockResolvedValue(lunch),
        find: findOf(seen),
        draftsFromText: draftsOf({ mealStated: false, items: [{ ...YOGURT, grams: 160 }] }),
        day: dayOf(lunch),
      });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      const reply = await service.correct(USER, '160 g de iogurte', {}, NOW);
      expect(foods.readText).not.toHaveBeenCalled();
      expect(foods.replaceItems).toHaveBeenCalledWith(USER, 'log-foto', 'AFTERNOON_SNACK', [
        { ...plain(YOGURT), grams: 160 },
        plain(NUTS),
      ]);
      expect(reply?.messages[0]).toMatch(/Qual refeição é essa\?/);
    });

    it('fala da foto que espera a refeição também quando ainda não há outro registro', async () => {
      const seen = log({ id: 'log-foto', confirmed: false, source: 'PHOTO' });
      const { service, foods, open } = build({
        find: findOf(seen),
        draftsFromText: draftsOf({ mealStated: false, items: [{ ...YOGURT, grams: 160 }] }),
        day: dayOf(),
      });
      open.push({ logId: 'log-foto', choices: ['DINNER'] });
      await service.correct(USER, '160 g de iogurte', {}, NOW);
      expect(foods.replaceItems.mock.calls[0]?.[1]).toBe('log-foto');
    });

    it('sem alimento legível, pergunta o que falta', async () => {
      const { service } = build({
        latestLog: vi.fn().mockResolvedValue(log()),
        readText: readingOf({ items: [], needsClarification: 'Qual alimento mudou?' }),
      });
      expect(await service.correct(USER, 'errado', {}, NOW)).toEqual({
        status: 'ASKED',
        messages: ['Qual alimento mudou?'],
      });

      const silent = build({
        latestLog: vi.fn().mockResolvedValue(log()),
        readText: readingOf({ items: [] }),
      });
      expect(await silent.service.correct(USER, 'errado', {}, NOW)).toEqual({
        status: 'ASKED',
        messages: [FOOD_CLARIFICATION_FALLBACK],
      });
    });
  });
});
