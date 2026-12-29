import { DEFAULT_BEHAVIOR_FLAGS, WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_PAIN_RULES } from '../coaching/safety/sentinel-rules';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import type { RouteItem, RouteOutput } from './route-task';

const ROUTE_ON = {
  ...DEFAULT_BEHAVIOR_FLAGS,
  conversationContext: 'turns',
  conversationQuality: 'v2',
};
const LINKS = { day: 'https://movivo/hoje/x', reassessment: null, checkIn: null };

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    set: vi.fn(async (key: string, value: string, ...args: unknown[]) => {
      if (args.includes('NX') && store.has(key)) return null;
      store.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    del: vi.fn(async (key: string) => store.delete(key)),
    exists: vi.fn(async (...keys: string[]) => keys.filter((key) => store.has(key)).length),
  };
}

const item = (intent: RouteItem['intent'], text: string, extra: Partial<RouteItem> = {}) => ({
  intent,
  text,
  ...extra,
});

function build(options: {
  items: RouteItem[];
  flags?: Record<string, unknown>;
  failFood?: boolean;
  foodAsks?: boolean;
  classify?: Record<string, unknown>;
}) {
  const inputs: { id: string; input: Record<string, unknown> }[] = [];
  const route: RouteOutput = {
    items: options.items,
    primary: 0,
    reports: [],
    reasoning: 'low',
    confidence: 'HIGH',
  };
  const runner = {
    run: vi.fn(async (task: { id: string }, input: Record<string, unknown>) => {
      inputs.push({ id: task.id, input });
      if (task.id === 'safety.detect_risk_signals') return { output: { signals: [] } };
      if (task.id === 'conversation.route_inbound') return { output: route };
      if (task.id === 'conversation.classify_inbound') {
        return {
          output: {
            availableWeekdays: null,
            scope: 'UNSPECIFIED',
            minutesAvailable: null,
            exerciseMention: null,
            swapReason: null,
            reports: [],
            ...options.classify,
          },
        };
      }
      return { output: { reply: `voz de ${task.id}`, needsProfessional: false } };
    }),
  };
  const foodChat = {
    answerPhotoCheck: vi.fn(async () => null),
    answerMealQuestion: vi.fn(async () => null),
    addWater: vi.fn(async (_u: string, ml: number) => ({ messages: [`${ml} ml anotados`] })),
    logText: vi.fn(async (_u: string, text: string) => {
      if (options.failFood) throw new Error('banco fora');
      if (options.foodAsks) return { status: 'NEEDS_MEAL', messages: ['foi almoço ou jantar?'] };
      return { status: 'LOGGED', messages: [`anotado: ${text}`] };
    }),
  };
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const openCase = vi.fn(async () => undefined);
  const evidence = [{ id: 'kb-1', title: 'Volume semanal', text: 'de 10 a 20 séries semanais' }];
  const retrieval = {
    evidenceFor: vi.fn(async () => evidence),
    evidenceForQuestions: vi.fn(async () => evidence),
  };
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: { current: async () => options.flags ?? ROUTE_ON },
    redis: fakeRedis(),
    keys: { forUser: (...parts: string[]) => parts.join(':') },
    runner,
    state: {
      read: vi.fn(async () => ({
        slices: { identity: { timezone: 'America/Sao_Paulo' }, safety: [] },
      })),
    },
    policies: { sentinel: vi.fn(async () => ({ pain: DEFAULT_PAIN_RULES, bySignal: {} })) },
    safety: { raise: vi.fn() },
    forbiddenTopics: { evaluate: vi.fn(async () => null) },
    faq: { match: vi.fn(async () => null) },
    guardrails: { evaluate: vi.fn(async () => []) },
    retrieval,
    links: { current: vi.fn(async () => LINKS) },
    foodChat,
    observations: { record: vi.fn() },
    queues: { enqueue: vi.fn() },
    openCase,
    logger,
    db: { runAsUser: vi.fn(async () => []) },
  });
  const handle = (text: string) =>
    (
      o as unknown as {
        handle: (
          input: unknown,
        ) => Promise<{ status: string; reply: string | null; intent?: string }>;
      }
    ).handle.call(o, {
      userId: 'u1',
      text,
      messageIds: [`m-${Math.random()}`],
      correlationId: 'c1',
      now: new Date('2026-11-25T15:00:00Z'),
    });
  const voiceInput = () =>
    inputs.find((entry) => entry.input.situation !== undefined)?.input as
      { topic: string; situation: { kind: string; facts: Record<string, unknown> } } | undefined;
  const dispatch = (intent: Record<string, unknown>, text: string) =>
    (
      o as unknown as {
        dispatch: (ctx: unknown, intent: unknown, text: string) => Promise<{ intent?: string }>;
      }
    ).dispatch.call(
      o,
      { userId: 'u1', speaker: { sources: {}, persona: 'PERSONA_FEMALE' }, raised: [] },
      intent,
      text,
    );
  const answerInput = () =>
    inputs.find((entry) => entry.input.topic !== undefined)?.input as
      { evidence?: unknown[] } | undefined;
  return {
    handle,
    inputs,
    foodChat,
    logger,
    openCase,
    voiceInput,
    dispatch,
    runner,
    retrieval,
    answerInput,
  };
}

describe('mensagem com vários assuntos', () => {
  it('com a chave desligada, segue o classificador de sempre', async () => {
    const { handle, inputs } = build({
      items: [],
      flags: DEFAULT_BEHAVIOR_FLAGS,
      classify: { intent: 'WATER_LOG', waterMl: 300 },
    });
    expect((await handle('bebi 300 ml')).reply).toBe('300 ml anotados');
    expect(inputs.map((entry) => entry.id)).not.toContain('conversation.route_inbound');
  });

  it('um assunto só segue o fluxo de sempre, sem voz a mais', async () => {
    const { handle, voiceInput } = build({
      items: [item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 })],
    });
    const result = await handle('bebi 500 ml');
    expect(result).toMatchObject({
      status: 'INFORMED',
      reply: '500 ml anotados',
      intent: 'WATER_LOG',
    });
    expect(voiceInput()).toBeUndefined();
  });

  it('só registros: cada um recebe o seu trecho, sem voz, e o link vai literal no fim', async () => {
    const { handle, foodChat, voiceInput } = build({
      items: [
        item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }),
        item('FOOD_LOG', 'comi uma maçã'),
        item('LINK_REQUEST', 'me manda o link'),
      ],
    });
    const result = await handle('bebi 500 ml, comi uma maçã e me manda o link');
    expect(foodChat.logText).toHaveBeenCalledWith('u1', 'comi uma maçã', expect.any(Date), {});
    expect(voiceInput()).toBeUndefined();
    expect(result).toEqual({
      status: 'INFORMED',
      reply: ['500 ml anotados', 'anotado: comi uma maçã', msg.linkMessage(LINKS)].join(
        WHATSAPP_BUBBLE_SEPARATOR,
      ),
      intent: 'MULTI_TOPIC',
    });
  });

  it('registro e pergunta: a voz responde tudo com o que foi feito e a pergunta reescrita', async () => {
    const { handle, voiceInput } = build({
      items: [
        item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }),
        item('NUTRITION_QUESTION', 'e o pós?', { question: 'Quanto de proteína no pós-treino?' }),
        item('TRAINING_QUESTION', 'e o treino?'),
        item('GREETING', 'bom dia'),
      ],
    });
    const result = await handle('bom dia, bebi 500 ml. e o pós? e o treino?');
    expect(voiceInput()).toMatchObject({
      topic: 'NUTRITION',
      situation: {
        kind: 'MULTI_TOPIC',
        facts: {
          action1: '500 ml anotados',
          question1: 'Quanto de proteína no pós-treino?',
          question2: 'e o treino?',
        },
      },
    });
    expect(result.status).toBe('INFORMED');
    expect(result.intent).toBe('MULTI_TOPIC');
    expect(result.reply).toMatch(/^voz de /);
  });

  it('fluxo executado sai no balão dele, o segundo fluxo fica adiado e o status mais forte vence', async () => {
    const { handle, voiceInput, openCase } = build({
      items: [
        item('HUMAN_REVIEW', 'quero falar com um profissional'),
        item('SESSION_MOVE', 'passa o treino de hoje pra sexta'),
      ],
    });
    const result = await handle(
      'quero falar com um profissional e passa o treino de hoje pra sexta',
    );
    expect(openCase).toHaveBeenCalled();
    expect(voiceInput()).toMatchObject({
      topic: 'GENERAL',
      situation: {
        facts: { sent1: msg.HUMAN_REVIEW_MESSAGE, deferred1: 'passa o treino de hoje pra sexta' },
      },
    });
    expect(result.status).toBe('ESCALATED');
    expect(result.reply?.split(WHATSAPP_BUBBLE_SEPARATOR).at(-1)).toBe(msg.HUMAN_REVIEW_MESSAGE);
  });

  it('registro que falha vira fato de falha e a voz avisa', async () => {
    const { handle, voiceInput, logger } = build({
      failFood: true,
      items: [item('WATER_LOG', 'bebi 1 litro', { waterMl: 1000 }), item('FOOD_LOG', 'comi pão')],
    });
    const result = await handle('bebi 1 litro e comi pão');
    expect(voiceInput()?.situation.facts).toEqual({
      action1: '1000 ml anotados',
      failed1: 'comi pão',
    });
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ intent: 'FOOD_LOG', event: 'conversation_topic_failed' }),
      expect.any(String),
    );
    expect(result.reply).toMatch(/^voz de /);
  });

  it('dor entre os assuntos leva a mensagem inteira para o cuidado', async () => {
    const { handle, foodChat, logger } = build({
      items: [
        item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }),
        item('PAIN_OR_SYMPTOM', 'meu joelho dói'),
      ],
    });
    const result = await handle('bebi 500 ml e meu joelho dói');
    expect(foodChat.addWater).not.toHaveBeenCalled();
    expect(result.reply).toBe('voz de recovery.answer_pain');
    expect(logger.info).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'conversation_topics_dropped_for_care' }),
      expect.any(String),
    );
  });

  it('acontecimento difícil entre os assuntos também vai para o acolhimento', async () => {
    const { handle, voiceInput } = build({
      items: [
        item('LIFE_EVENT', 'minha vó faleceu'),
        item('WATER_LOG', 'bebi água', { waterMl: 200 }),
      ],
    });
    await handle('minha vó faleceu, bebi água');
    expect(voiceInput()?.situation.kind).toBe('LIFE_EVENT');
  });

  it('o despacho direto de um acontecimento difícil acolhe', async () => {
    const { dispatch, voiceInput } = build({ items: [] });
    await dispatch({ intent: 'LIFE_EVENT', reports: [] }, 'perdi meu emprego');
    expect(voiceInput()?.situation.kind).toBe('LIFE_EVENT');
  });
});

describe('descartes junto de outros assuntos', () => {
  it('só descartes: a mensagem segue pelo assunto principal e o aluno recebe resposta', async () => {
    const { handle, voiceInput } = build({
      items: [item('GREETING', 'bom dia!'), item('WELLBEING_REPORT', 'dormi super mal')],
    });
    const result = await handle('bom dia! dormi super mal');
    expect(result.reply).not.toBeNull();
    expect(result.intent).not.toBe('MULTI_TOPIC');
    expect(voiceInput()?.situation.kind).not.toBe('MULTI_TOPIC');
  });

  it('descarte e um assunto: vai pelo caminho de um assunto só, sem voz a mais', async () => {
    const { handle, voiceInput } = build({
      items: [item('GREETING', 'bom dia'), item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 })],
    });
    expect(await handle('bom dia, bebi 500 ml')).toMatchObject({
      status: 'INFORMED',
      reply: '500 ml anotados',
      intent: 'WATER_LOG',
    });
    expect(voiceInput()).toBeUndefined();
  });

  it('descarte e uma dúvida: a busca usa a pergunta reescrita da dúvida', async () => {
    const { handle, retrieval } = build({
      items: [
        item('GREETING', 'oi'),
        item('TRAINING_QUESTION', 'e de costas?', { question: 'Quantas séries de costas?' }),
      ],
    });
    await handle('oi, e de costas?');
    expect(retrieval.evidenceForQuestions).toHaveBeenCalledWith(
      ['Quantas séries de costas?', 'oi, e de costas?'],
      {},
    );
  });
});

describe('registro que pergunta', () => {
  it('vira o fluxo da mensagem: a pergunta sai literal e o pedido de fluxo fica adiado', async () => {
    const { handle, voiceInput } = build({
      foodAsks: true,
      items: [
        item('FOOD_LOG', 'almocei frango'),
        item('SESSION_MOVE', 'passa o treino de hoje pra sexta'),
        item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }),
      ],
    });
    const result = await handle('almocei frango, passa o treino de hoje pra sexta e bebi 500 ml');
    expect(voiceInput()?.situation.facts).toEqual({
      sent1: 'foi almoço ou jantar?',
      deferred1: 'passa o treino de hoje pra sexta',
      deferred2: 'bebi 500 ml',
    });
    expect(result.status).toBe('ASKED');
    expect(result.reply?.split(WHATSAPP_BUBBLE_SEPARATOR)).toContain('foi almoço ou jantar?');
  });

  it('sem nada mais a explicar, a pergunta do registro vai literal depois dos outros registros', async () => {
    const { handle, voiceInput } = build({
      foodAsks: true,
      items: [item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }), item('FOOD_LOG', 'comi pão')],
    });
    expect(await handle('bebi 500 ml e comi pão')).toEqual({
      status: 'ASKED',
      reply: ['500 ml anotados', 'foi almoço ou jantar?'].join(WHATSAPP_BUBBLE_SEPARATOR),
      intent: 'MULTI_TOPIC',
    });
    expect(voiceInput()).toBeUndefined();
  });
});

describe('busca nos artigos pela pergunta reescrita', () => {
  it('uma dúvida busca pela pergunta reescrita e pelo texto do aluno, e a evidência chega à resposta', async () => {
    const { handle, retrieval, answerInput } = build({
      items: [
        item('TRAINING_QUESTION', 'e de costas?', {
          question: 'Quantas séries semanais de costas para hipertrofia?',
        }),
      ],
    });
    await handle('e de costas?');
    expect(retrieval.evidenceForQuestions).toHaveBeenCalledWith(
      ['Quantas séries semanais de costas para hipertrofia?', 'e de costas?'],
      {},
    );
    expect(retrieval.evidenceFor).not.toHaveBeenCalled();
    expect(answerInput()?.evidence).toHaveLength(1);
  });

  it('sem pergunta reescrita, busca pelo texto do aluno como antes', async () => {
    const { handle, retrieval } = build({
      items: [item('MOTIVATION', 'tô sem vontade de treinar')],
    });
    await handle('tô sem vontade de treinar');
    expect(retrieval.evidenceFor).toHaveBeenCalledWith('tô sem vontade de treinar', {
      hint: 'MOTIVATION',
    });
  });

  it('com o roteador desligado, a busca segue com o texto cru', async () => {
    const { handle, retrieval } = build({
      items: [],
      flags: DEFAULT_BEHAVIOR_FLAGS,
      classify: { intent: 'TRAINING_QUESTION' },
    });
    await handle('e de costas?');
    expect(retrieval.evidenceFor).toHaveBeenCalledWith('e de costas?', {});
    expect(retrieval.evidenceForQuestions).not.toHaveBeenCalled();
  });

  it('várias dúvidas na mesma mensagem: uma busca por dúvida, reescrita quando houver, e uma pelo texto', async () => {
    const { handle, retrieval } = build({
      items: [
        item('WATER_LOG', 'bebi 500 ml', { waterMl: 500 }),
        item('NUTRITION_QUESTION', 'e o pós?', { question: 'Quanto de proteína no pós-treino?' }),
        item('TRAINING_QUESTION', 'e o treino?'),
      ],
    });
    await handle('bebi 500 ml. e o pós? e o treino?');
    expect(retrieval.evidenceForQuestions).toHaveBeenCalledWith(
      ['Quanto de proteína no pós-treino?', 'e o treino?', 'bebi 500 ml. e o pós? e o treino?'],
      {},
    );
  });

  it('sem nenhuma dúvida na mensagem, a resposta de vários assuntos não busca nos artigos', async () => {
    const { handle, retrieval } = build({
      items: [item('WATER_LOG', 'bebi 1 litro', { waterMl: 1000 }), item('FOOD_LOG', 'comi pão')],
    });
    await handle('bebi 1 litro e comi pão');
    expect(retrieval.evidenceForQuestions).not.toHaveBeenCalled();
    expect(retrieval.evidenceFor).not.toHaveBeenCalled();
  });
});
