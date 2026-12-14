import { describe, expect, it, vi } from 'vitest';

import { FoodChatService, outsideTable } from './food-chat.service';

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
    draftFromText: vi.fn().mockResolvedValue({
      logId: 'log-novo',
      meal: 'AFTERNOON_SNACK',
      items: [MANGO],
      totals: TOTALS,
      needsClarification: null,
      mealStated: true,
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
  const service = new FoodChatService(
    foods as never,
    runner as never,
    state as never,
    { render: vi.fn() } as never,
    {} as never,
    redis as never,
    keys as never,
    questions as never,
    queues as never,
    { setContext: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, foods, redis, store, questions, queues, open };
}

describe('FoodChatService · consulta sem registro', () => {
  it('"quantas calorias tem uma manga?" responde os números e não grava nada', async () => {
    const { service, foods, store } = build();
    const reply = await service.queryText(USER, 'quantas calorias tem uma manga?', NOW);
    expect(reply.status).toBe('ANSWERED');
    expect(reply.messages[0]).toMatch(/Calorias: 128 kcal/);
    expect(reply.messages[0]).toMatch(/não registrei nada/);
    expect(foods.draftFromText).not.toHaveBeenCalled();
    expect(foods.confirm).not.toHaveBeenCalled();
    expect(JSON.parse(store.get('meal-log:query') as string)).toEqual([
      { label: 'manga', grams: 200 },
    ]);
  });

  it('"comi" depois da consulta registra o que foi consultado e encerra a consulta', async () => {
    const { service, foods, store } = build();
    await service.queryText(USER, 'quantas calorias tem uma manga?', NOW);
    const reply = await service.logText(USER, 'comi', NOW);
    expect(foods.draftFromText.mock.calls[0]?.[3]).toMatchObject({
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
    const { service, foods, store } = build({ latestLog });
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
    const { service, foods, store } = build({ latestLog, find });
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
  });

  it('sem registro para corrigir devolve nulo (quem chama trata como registro novo)', async () => {
    const { service } = build();
    expect(await service.correct(USER, 'no jantar foram 2', { meal: 'DINNER' }, NOW)).toBeNull();
  });
});

describe('itens fora da tabela', () => {
  it('separa o que entrou por estimativa do que ficou sem número', () => {
    expect(
      outsideTable([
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
    ).toEqual({ estimatedLabels: ['pizza'], unmatchedLabels: ['farofa da vó'] });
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
      /^Anotei: arroz branco cozido\.\nQual refeição é essa\?\n1\. Almoço\n2\. Jantar\n/,
    );
    expect(reply.messages[0]).toMatch(/Me responde com o número ou o nome da refeição\.$/);
    expect(questions.push).toHaveBeenCalledWith(USER, {
      logId: 'log-foto',
      choices: ['LUNCH', 'DINNER'],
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
    const draftFromText = vi
      .fn()
      .mockResolvedValueOnce(unstated('log-1'))
      .mockResolvedValueOnce(unstated('log-2'));
    const { service, foods } = build({ draftFromText });
    const first = await service.logText(USER, 'arroz com frango', NOW);
    expect(first.messages[0]).toMatch(/Qual refeição é essa\?\n1\. Lanche da manhã\n2\. Almoço/);
    const second = await service.logText(USER, 'um suco de laranja', NOW);
    expect(second.messages).toEqual([
      'Anotei também: arroz branco cozido. Assim que você me disser a refeição do registro anterior, eu pergunto a deste.',
    ]);
    expect(foods.draftFromText.mock.calls[0]?.[3]).not.toHaveProperty('pendingMeal');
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
    expect(foods.draftFromText).not.toHaveBeenCalled();
  });

  it('"comi isso" com pergunta aberta repete a pergunta', async () => {
    const { service, open } = build({ find: vi.fn().mockResolvedValue(stored()) });
    open.push({ logId: 'log-foto', choices: ['LUNCH', 'DINNER'] });
    const reply = await service.logText(USER, 'comi isso', NOW);
    expect(reply.status).toBe('ASKED');
    expect(reply.messages[0]).toMatch(/Qual refeição é essa\?/);
  });

  it('"comi isso" sem nada recente segue para o intérprete', async () => {
    const { service, foods } = build();
    await service.logText(USER, 'comi isso', NOW);
    expect(foods.draftFromText).toHaveBeenCalled();
  });

  it('lembrete marca que esperamos um registro; a pergunta aberta aparece para a rotina', async () => {
    const { service, open } = build();
    expect(await service.isExpecting(USER)).toBe(false);
    await service.markExpecting(USER);
    expect(await service.isExpecting(USER)).toBe(true);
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
