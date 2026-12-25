import { DEFAULT_BEHAVIOR_FLAGS, WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AgentTurnOutcome, AgentTurnRequest } from './agent/conversation-agent.service';
import { DEFAULT_PAIN_RULES } from '../coaching/safety/sentinel-rules';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import type { RouteItem } from './route-task';

const AGENT_ON = {
  conversationQuality: 'v2',
  conversationContext: 'turns',
  conversationEngine: 'agent',
};

const NOTHING = {
  writesAttempted: 0,
  writesCompleted: 0,
  asked: false,
  answered: false,
  forwarded: false,
  literals: [],
  confirmations: [],
  settled: [],
  unsettled: [],
};
const answered = (extra: Record<string, unknown> = {}): AgentTurnOutcome =>
  ({
    kind: 'ANSWERED',
    topic: 'TRAINING',
    reply: 'voz do agente',
    needsProfessional: false,
    effects: NOTHING,
    ...extra,
  }) as AgentTurnOutcome;

const water: RouteItem = { intent: 'WATER_LOG', text: 'bebi 500 ml', waterMl: 500 };
const question: RouteItem = {
  intent: 'TRAINING_QUESTION',
  text: 'e de costas?',
  question: 'Quantas séries de costas?',
};

function build(options: {
  items: RouteItem[];
  outcome?: AgentTurnOutcome;
  flags?: Record<string, unknown>;
  signals?: string[];
  retrieval?: null;
  forbidden?: string;
  elapsedMs?: number;
  reasoning?: string;
}) {
  const runner = {
    run: vi.fn(async (task: { id: string }) => {
      if (task.id === 'safety.detect_risk_signals') return { output: { signals: [] } };
      if (task.id === 'conversation.route_inbound') {
        return {
          output: {
            items: options.items,
            primary: 0,
            reports: [],
            reasoning: options.reasoning ?? 'low',
            confidence: 'HIGH',
          },
        };
      }
      if (task.id === 'conversation.classify_inbound') {
        return { output: { intent: 'WATER_LOG', waterMl: 100, reports: [] } };
      }
      return { output: { reply: `voz de ${task.id}`, needsProfessional: false } };
    }),
  };
  const agentRequests: AgentTurnRequest[] = [];
  const agent = {
    reply: vi.fn(async (request: AgentTurnRequest) => {
      agentRequests.push(request);
      if (options.elapsedMs) vi.setSystemTime(Date.now() + options.elapsedMs);
      return options.outcome ?? answered();
    }),
  };
  const openCase = vi.fn(async () => undefined);
  const logger = { info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const evidenceForQuestions = vi.fn(async () => [{ id: 'k', title: 't', text: 'x' }]);
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: { current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, ...(options.flags ?? AGENT_ON) }) },
    redis: {
      set: vi.fn(async () => 'OK'),
      get: vi.fn(async () => null),
      del: vi.fn(async () => 1),
      exists: vi.fn(async () => 0),
    },
    keys: { forUser: (...parts: string[]) => parts.join(':') },
    runner,
    agent,
    state: {
      read: vi.fn(async () => ({
        slices: { identity: { timezone: 'America/Sao_Paulo' }, safety: [] },
      })),
    },
    policies: { sentinel: vi.fn(async () => ({ pain: DEFAULT_PAIN_RULES, bySignal: {} })) },
    safety: { raise: vi.fn() },
    forbiddenTopics: {
      evaluate: vi.fn(async () => (options.forbidden ? { label: options.forbidden } : null)),
    },
    faq: { match: vi.fn(async () => null) },
    guardrails: {
      evaluate: vi.fn(async (input: string) =>
        input ? (options.signals ?? []).map((label) => ({ label })) : [],
      ),
    },
    retrieval: options.retrieval === null ? null : { evidenceForQuestions, evidenceFor: vi.fn() },
    links: { shortUrl: vi.fn(async () => 'https://movivo/hoje/x') },
    foodChat: {
      answerPhotoCheck: vi.fn(async () => null),
      answerMealQuestion: vi.fn(async () => null),
      addWater: vi.fn(async (_u: string, ml: number) => ({ messages: [`${ml} ml anotados`] })),
    },
    observations: { record: vi.fn() },
    queues: { enqueue: vi.fn() },
    openCase,
    logger,
    db: { runAsUser: vi.fn(async () => []) },
  });
  const handle = (text: string) =>
    ConversationOrchestrator.prototype.handle.call(o as never, {
      userId: 'u1',
      text,
      messageIds: [`m-${Math.random()}`],
      correlationId: 'c1',
    });
  return { handle, agent, agentRequests, openCase, logger, runner, evidenceForQuestions };
}

const taskIds = (runner: { run: { mock: { calls: unknown[][] } } }) =>
  runner.run.mock.calls.map(([task]) => (task as { id: string }).id);

describe('motor do agente no chat', () => {
  it('com a chave em agent, a voz do agente responde e nada passa pelas rotas', async () => {
    const { handle, agentRequests, runner } = build({ items: [question] });
    expect(await handle('e de costas?')).toEqual({
      status: 'ANSWERED',
      reply: 'voz do agente',
      intent: 'AGENT',
    });
    expect(agentRequests[0]).toMatchObject({
      userId: 'u1',
      text: 'e de costas?',
      correlationId: 'c1',
      items: [question],
      signals: [],
    });
    expect(taskIds(runner)).toEqual(['safety.detect_risk_signals', 'conversation.route_inbound']);
  });

  it.each([
    [{ conversationQuality: 'v2', conversationContext: 'turns', conversationEngine: 'routes' }, 0],
    [
      { conversationQuality: 'legacy', conversationContext: 'turns', conversationEngine: 'agent' },
      1,
    ],
    [{ conversationQuality: 'v2', conversationContext: 'legacy', conversationEngine: 'agent' }, 1],
  ])('sem as três chaves ligadas, seguem as rotas (%o)', async (flags, downgrades) => {
    const { handle, agent, logger } = build({ items: [water], flags });
    expect((await handle('bebi água')).reply).toContain('ml anotados');
    expect(agent.reply).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledTimes(downgrades);
  });

  it('a pergunta literal do serviço sai num balão depois da fala dos outros assuntos', async () => {
    const { handle } = build({
      items: [water, question],
      outcome: answered({
        effects: {
          ...NOTHING,
          writesAttempted: 1,
          asked: true,
          literals: ['só hoje ou no plano?'],
        },
      }),
    });
    expect(await handle('troca o supino. e de costas?')).toMatchObject({
      status: 'ASKED',
      reply: ['voz do agente', 'só hoje ou no plano?'].join(WHATSAPP_BUBBLE_SEPARATOR),
    });
  });

  it('quando o serviço já pergunta, a fala não faz outra pergunta', async () => {
    const outcome = answered({
      reply: 'Vamos ajustar. Que horas você treina?',
      effects: { ...NOTHING, writesAttempted: 1, asked: true, literals: ['Qual refeição?'] },
    });
    const both = build({ items: [water, question], outcome });
    expect((await both.handle('bebi água. me passa um lanche')).reply).toBe(
      ['Vamos ajustar.', 'Qual refeição?'].join(WHATSAPP_BUBBLE_SEPARATOR),
    );
    const alone = build({ items: [question], outcome });
    expect((await alone.handle('me passa um lanche')).reply).toBe('Qual refeição?');
  });

  it('atendimento que já traz a resposta inteira dispensa a abertura, menos com outro assunto', async () => {
    const link: RouteItem = { intent: 'LINK_REQUEST', text: 'me manda o link' };
    const outcome = answered({
      effects: { ...NOTHING, writesAttempted: 1, answered: true, literals: ['o link'] },
    });
    expect((await build({ items: [link], outcome }).handle('me manda o link')).reply).toBe(
      'o link',
    );
    expect(
      (await build({ items: [link, question], outcome }).handle('o link. e de costas?')).reply,
    ).toBe(['voz do agente', 'o link'].join(WHATSAPP_BUBBLE_SEPARATOR));
  });

  it('atendimento que já respondeu vale, mesmo se a fala do agente falhar', async () => {
    const recipe: RouteItem = {
      intent: 'RECIPE_REQUEST',
      text: 'o que faço?',
      question: 'O que faço?',
    };
    const failed = {
      kind: 'FAILED',
      topic: 'NUTRITION',
      error: new Error('prazo'),
      effects: { ...NOTHING, writesAttempted: 1, literals: ['a receita'] },
    };
    const alone = build({ items: [recipe], outcome: failed as never });
    expect(await alone.handle('o que faço?')).toMatchObject({ reply: 'a receita' });
    expect(alone.openCase).not.toHaveBeenCalled();
    const both = build({ items: [recipe, question], outcome: failed as never });
    expect((await both.handle('o que faço? e de costas?')).reply).toContain('a receita');
    expect(both.openCase).toHaveBeenCalled();
  });

  it('as ferramentas executam pelo mesmo despacho das rotas e pela mesma busca de artigos', async () => {
    const { handle, agentRequests, evidenceForQuestions } = build({ items: [question, water] });
    await handle('bebi 500 ml. e de costas?');
    const ports = agentRequests[0]?.ports as AgentTurnRequest['ports'];
    expect(await ports.flow({ intent: 'WATER_LOG', waterMl: 500 }, 'bebi 500 ml')).toMatchObject({
      status: 'INFORMED',
      reply: '500 ml anotados',
    });
    expect(await ports.evidence(['Quantas séries?'])).toHaveLength(1);
    expect(evidenceForQuestions).toHaveBeenCalledWith(['Quantas séries?']);
  });

  it('sem a busca de artigos, a evidência volta vazia', async () => {
    const { handle, agentRequests } = build({ items: [question], retrieval: null });
    await handle('e de costas?');
    expect(await agentRequests[0]?.ports.evidence(['x'])).toEqual([]);
  });

  it('dor continua no cuidado, sem agente; cumprimento segue o caminho de sempre', async () => {
    const pain = build({ items: [water, { intent: 'PAIN_OR_SYMPTOM', text: 'joelho dói' }] });
    expect((await pain.handle('bebi água e meu joelho dói')).reply).toBe(
      'voz de recovery.answer_pain',
    );
    expect(pain.agent.reply).not.toHaveBeenCalled();
    const greeting = build({ items: [{ intent: 'GREETING', text: 'oi' }] });
    await greeting.handle('oi');
    expect(greeting.agent.reply).not.toHaveBeenCalled();
  });

  it('a dificuldade da triagem chega ao agente e escolhe o modelo do cumprimento', async () => {
    const hard = build({ items: [question], reasoning: 'high' });
    await hard.handle('compara minhas últimas semanas');
    expect(hard.agentRequests[0]?.difficulty).toBe('high');

    const spoken = async (flags?: Record<string, unknown>) => {
      const { handle, runner } = build({
        items: [{ intent: 'GREETING', text: 'oi' }],
        reasoning: 'none',
        flags,
      });
      await handle('oi');
      const [task, , options] = runner.run.mock.calls.at(-1) as unknown as [
        { id: string; tier: string },
        unknown,
        { routeReason?: string },
      ];
      return { id: task.id, tier: task.tier, reason: options.routeReason };
    };
    const id = 'conversation.answer_question';
    expect(await spoken()).toEqual({ id, tier: 'FAST', reason: 'saudacao:none' });
    expect(await spoken({ ...AGENT_ON, conversationEngine: 'routes' })).toEqual({
      id,
      tier: 'STANDARD',
      reason: undefined,
    });
  });

  it('assunto sensível: a resposta vai e o caso é aberto', async () => {
    const { handle, openCase } = build({ items: [question], signals: ['remédio'] });
    expect(await handle('posso tomar remédio e treinar?')).toMatchObject({
      status: 'ESCALATED',
      reply: 'voz do agente',
    });
    expect(openCase).toHaveBeenCalledWith(
      'u1',
      'NO_APPLICABLE_POLICY',
      'TRAINING',
      expect.stringContaining('remédio'),
      'NORMAL',
      expect.objectContaining({ cause: 'NEEDS_PROFESSIONAL' }),
    );
  });

  it('sinal sensível em registro puro não abre caso, mas chega ao agente', async () => {
    const { handle, agentRequests, openCase } = build({ items: [water], signals: ['remédio'] });
    expect((await handle('bebi 500 ml com o remédio')).status).toBe('ANSWERED');
    expect(agentRequests[0]).toMatchObject({ signals: [], sensitive: true });
    expect(openCase).not.toHaveBeenCalled();
  });

  it('encaminhamento pedido pelo agente também abre o caso', async () => {
    const { handle, openCase } = build({
      items: [question],
      outcome: answered({ needsProfessional: true }),
    });
    expect((await handle('e esse exame?')).status).toBe('ESCALATED');
    expect(openCase).toHaveBeenCalledTimes(1);
  });

  it('caso já aberto pela ferramenta não é aberto duas vezes', async () => {
    const { handle, openCase } = build({
      items: [question],
      outcome: answered({
        needsProfessional: true,
        effects: { ...NOTHING, writesAttempted: 1, forwarded: true },
      }),
    });
    expect((await handle('preciso da equipe')).status).toBe('ESCALATED');
    expect(openCase).not.toHaveBeenCalled();
  });

  it('resposta insegura vira resposta segura, mantendo o que foi feito e a pergunta', async () => {
    const { handle } = build({
      items: [question],
      outcome: {
        kind: 'UNSAFE',
        topic: 'HEALTH',
        concerns: ['indica remédio'],
        effects: {
          ...NOTHING,
          writesAttempted: 1,
          writesCompleted: 1,
          confirmations: ['500 ml anotados'],
          settled: [],
          unsettled: [],
          literals: ['foi almoço?'],
        },
      },
    });
    expect(await handle('bebi 500 ml, qual remédio tomo?')).toMatchObject({
      status: 'ESCALATED',
      reply: ['500 ml anotados', 'voz de conversation.safe_answer', 'foi almoço?'].join(
        WHATSAPP_BUBBLE_SEPARATOR,
      ),
    });
  });
});

describe('agente sem resposta', () => {
  const failed = (effects: Record<string, unknown>): AgentTurnOutcome => ({
    kind: 'FAILED',
    topic: 'GENERAL',
    error: new Error('fora'),
    effects: { ...NOTHING, ...effects },
  });

  it('antes de qualquer escrita, a mensagem segue pelas rotas sem repetir a triagem', async () => {
    const { handle, runner } = build({ items: [water], outcome: failed({}) });
    expect(await handle('bebi 500 ml')).toMatchObject({ reply: '500 ml anotados' });
    expect(taskIds(runner).filter((id) => id === 'conversation.route_inbound')).toHaveLength(1);
  });

  it('depois de uma escrita, vai o que o serviço confirmou, sem refazer', async () => {
    const { handle } = build({
      items: [water],
      outcome: failed({
        writesAttempted: 1,
        writesCompleted: 1,
        confirmations: ['500 ml anotados'],
        settled: [],
        unsettled: [],
      }),
    });
    expect(await handle('bebi 500 ml')).toEqual({
      status: 'EXECUTED',
      reply: '500 ml anotados',
      intent: 'AGENT',
    });
  });

  it('escrita tentada e sem nada a contar: segura a resposta e chama a equipe', async () => {
    const { handle, openCase } = build({ items: [water], outcome: failed({ writesAttempted: 1 }) });
    expect(await handle('bebi 500 ml')).toMatchObject({
      status: 'ESCALATED',
      reply: msg.TECHNICAL_HOLD_MESSAGE,
    });
    expect(openCase).toHaveBeenCalledTimes(1);
  });

  it('dúvida junto da escrita: conta o que foi feito e avisa que a resposta vem depois', async () => {
    const { handle, openCase } = build({
      items: [water, question],
      outcome: failed({
        writesAttempted: 1,
        writesCompleted: 1,
        confirmations: ['500 ml anotados'],
      }),
    });
    expect(await handle('bebi 500 ml. e de costas?')).toMatchObject({
      status: 'ESCALATED',
      source: 'FIXED_TECHNICAL',
      reply: ['500 ml anotados', msg.TECHNICAL_HOLD_MESSAGE].join(WHATSAPP_BUBBLE_SEPARATOR),
    });
    expect(openCase).toHaveBeenCalledTimes(1);
  });

  it('sem tempo para as rotas, também segura a resposta', async () => {
    vi.useFakeTimers();
    try {
      const { handle } = build({ items: [water], outcome: failed({}), elapsedMs: 61_000 });
      expect((await handle('bebi 500 ml')).reply).toBe(msg.TECHNICAL_HOLD_MESSAGE);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('turnos barrados', () => {
  it('tema proibido sai marcado para não voltar ao histórico do agente', async () => {
    const { handle, agent } = build({ items: [question], forbidden: 'política' });
    expect(await handle('e a eleição?')).toMatchObject({
      reply: msg.FORBIDDEN_TOPIC_MESSAGE,
      guarded: true,
    });
    expect(agent.reply).not.toHaveBeenCalled();
  });

  it('emergência também sai marcada, mesmo com a fala escrita pelo especialista', async () => {
    const { handle } = build({ items: [question] });
    expect(await handle('estou com dor no peito e falta de ar')).toMatchObject({
      status: 'EMERGENCY',
      guarded: true,
    });
  });
});
