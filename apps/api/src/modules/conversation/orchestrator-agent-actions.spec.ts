import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import type { AgentToolPorts } from './agent/agent-tools';
import type { AgentTurnRequest } from './agent/conversation-agent.service';
import { DEFAULT_PAIN_RULES } from '../coaching/safety/sentinel-rules';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';
import type { ScheduleRequestOutput } from './schedule-request-task';
import type { WeekSession } from './session-move';
import type { LoggedWorkout, WorkoutReport } from '../training/workout-log';

const NOW = new Date('2026-12-21T12:00:00Z');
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

const session = (id: string, title: string, date: string): WeekSession => ({
  scheduledSessionId: id,
  planSessionKey: id.toUpperCase(),
  title,
  date,
  slot: 'ANY',
});
const LEGS = session('a', 'Inferiores', '2026-12-22');
const CHEST = session('b', 'Superiores', '2026-12-24');
const agendaRow = ({ scheduledSessionId, planSessionKey, title, date, slot }: WeekSession) => ({
  id: scheduledSessionId,
  key: planSessionKey,
  title,
  date,
  slot,
  modality: 'STRENGTH',
  status: 'PLANNED',
});
const PLAN_SESSION = {
  key: 'A',
  title: 'Inferiores',
  modality: 'STRENGTH',
  priority: 'KEY',
  estimatedMinutes: 60,
  weeklyFrequency: 1,
  estimatedLoad: 300,
  content: { modality: 'STRENGTH', exercises: [] },
};
const REPORT: WorkoutReport = {
  performedOn: '2026-12-20',
  plannedOn: '2026-12-22',
  modality: 'STRENGTH',
  partial: false,
  minutes: 50,
  rpe: null,
  metrics: null,
  said: 'treinei ontem',
};
const LOGGED: LoggedWorkout = {
  title: 'Inferiores',
  performedOn: '2026-12-20',
  partial: false,
  minutes: 50,
  rpe: null,
  metrics: null,
  known: false,
  moved: null,
  stillPlanned: null,
};
const ADD: ScheduleRequestOutput = {
  decision: 'ADD_THIS_WEEK',
  move: null,
  add: { planSessionKey: 'A', date: '2026-12-26' },
  routine: null,
  reply: 'Incluí Inferiores no sábado.',
  rationale: 'cabe na semana',
};

function build(options: {
  planned?: WeekSession[];
  skipped?: WeekSession[];
  decided?: ScheduleRequestOutput;
  act?: (ports: AgentToolPorts) => Promise<unknown>;
}) {
  const store = new Map<string, string>();
  const redis = {
    set: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
      return 'OK';
    }),
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    del: vi.fn(async (key: string) => Number(store.delete(key))),
    exists: vi.fn(async (...keys: string[]) => keys.filter((key) => store.has(key)).length),
  };
  const taskIds: string[] = [];
  const runner = {
    run: vi.fn(async (task: { id: string }) => {
      taskIds.push(task.id);
      if (task.id === 'safety.detect_risk_signals') return { output: { signals: [] } };
      if (task.id === 'training.schedule_request') return { output: options.decided ?? ADD };
      const items = [{ intent: 'TRAINING_QUESTION', text: 'x' }];
      return {
        output: { items, primary: 0, reports: [], reasoning: 'low', confidence: 'HIGH' },
      };
    }),
  };
  let acted: unknown;
  const agent = {
    reply: vi.fn(async ({ ports }: AgentTurnRequest) => {
      acted = await options.act?.(ports);
      const { proposal, reply = '' } = (acted ?? {}) as { proposal?: boolean; reply?: string };
      return {
        kind: 'ANSWERED',
        topic: 'TRAINING',
        reply: 'voz do agente',
        needsProfessional: false,
        effects: { ...NOTHING, literals: proposal ? [reply] : [] },
      };
    }),
  };
  const week = { planned: options.planned ?? [LEGS, CHEST] };
  const decideAndRun = vi.fn(async () => ({ verdict: 'EXECUTE', reasons: [] }));
  const openCase = vi.fn(async () => undefined);
  const recordWeight = vi.fn(async () => ({ status: 'EXECUTED', reply: 'Peso de hoje: 82 kg' }));
  const recordWorkout = vi.fn(async (): Promise<LoggedWorkout | null> => LOGGED);
  const shoppingList = vi.fn(async () => ({ status: 'INFORMED', reply: '14 ovos' }));
  const foodChat = {
    answerPhotoCheck: vi.fn(async () => null),
    answerMealQuestion: vi.fn(async () => null),
    logText: vi.fn(async () => ({
      status: 'LOGGED',
      messages: ['tem amendoim', '300 kcal'],
      alerts: ['tem amendoim'],
    })),
  };
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: { current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, ...AGENT_ON }) },
    redis,
    keys: { forUser: (...parts: string[]) => parts.join(':') },
    runner,
    agent,
    state: { read: vi.fn(async () => ({ slices: { identity: { timezone: null }, safety: [] } })) },
    policies: { sentinel: vi.fn(async () => ({ pain: DEFAULT_PAIN_RULES, bySignal: {} })) },
    safety: { raise: vi.fn() },
    forbiddenTopics: { evaluate: vi.fn(async () => null) },
    faq: { match: vi.fn(async () => null) },
    guardrails: { evaluate: vi.fn(async () => []) },
    retrieval: null,
    schedule: { extraSessionsInWeek: vi.fn(async () => 0) },
    executor: { decideAndRun },
    records: { recordWeight },
    workouts: { record: recordWorkout },
    mealCoach: { shoppingList },
    foodChat,
    queues: { enqueue: vi.fn() },
    openCase,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    weekSessions: vi.fn(async (_u: string, _t: string, status = 'PLANNED') =>
      status === 'SKIPPED' ? (options.skipped ?? []) : week.planned,
    ),
    db: {
      runAsUser: vi.fn(async (_u: string, _r: string, read: (tx: unknown) => unknown) => {
        const results = [week.planned.map(agendaRow), [PLAN_SESSION]];
        const query: Record<string, unknown> = {};
        for (const step of ['select', 'from', 'innerJoin', 'where', 'orderBy']) {
          query[step] = () => query;
        }
        query.then = (resolve: (rows: unknown) => void) => resolve(results.shift() ?? []);
        return read(query);
      }),
    },
  });
  const say = (text: string, receivedAt?: number) =>
    ConversationOrchestrator.prototype.handle.call(o as never, {
      userId: 'u1',
      text,
      messageIds: [`m-${Math.random()}`],
      correlationId: 'c1',
      now: NOW,
      ...(receivedAt === undefined ? {} : { receivedAt }),
    });
  return {
    say,
    store,
    acted: () => acted,
    agent,
    taskIds,
    week,
    decideAndRun,
    openCase,
    recordWeight,
    recordWorkout,
    shoppingList,
    foodChat,
  };
}

const moving = (from: string, to: string) => (ports: AgentToolPorts) => ports.moveSession(from, to);

describe('ações do agente pelos serviços da conversa', () => {
  it('move o treino do dia pedido, trocando com o que já estava lá', async () => {
    const chat = build({ act: moving('2026-12-22', '2026-12-24') });
    await chat.say('passa o de amanhã para quinta');
    expect(chat.acted()).toMatchObject({
      status: 'EXECUTED',
      reply: msg.sessionMovedMessage(
        { title: 'Inferiores', day: 'quinta' },
        { title: 'Superiores', day: 'amanhã' },
      ),
    });
    expect(chat.taskIds).not.toContain('training.schedule_request');
  });

  it('se ele não pode treinar no dia, o outro treino vai para o dia livre mais perto', async () => {
    const chat = build({ act: moving('2026-12-22', '2026-12-24') });
    await chat.say('amanhã não consigo treinar, passa pra quinta');
    expect(chat.acted()).toMatchObject({
      status: 'EXECUTED',
      reply: msg.sessionMovedMessage(
        { title: 'Inferiores', day: 'quinta' },
        { title: 'Superiores', day: 'quarta' },
      ),
    });
  });

  it('sem dia livre para os dois, pergunta qual ele prefere e não muda nada', async () => {
    const rest = ['2026-12-23', '2026-12-25', '2026-12-26', '2026-12-27'].map((date) =>
      session(date, 'Corrida', date),
    );
    const chat = build({
      planned: [LEGS, CHEST, ...rest],
      act: moving('2026-12-22', '2026-12-24'),
    });
    await chat.say('amanhã não consigo treinar, passa pra quinta');
    expect(chat.acted()).toMatchObject({
      status: 'ASKED',
      reply: msg.noFreeDayMessage('Inferiores', 'Superiores', 'quinta'),
    });
    expect(chat.decideAndRun).not.toHaveBeenCalled();
  });

  it('dia com dois treinos ou sem treino não muda nada e diz por quê', async () => {
    const both = [LEGS, { ...CHEST, date: LEGS.date }];
    const crowded = build({ planned: both, act: moving('2026-12-22', '2026-12-24') });
    await crowded.say('passa o de amanhã para quinta');
    expect(crowded.acted()).toMatchObject({
      status: 'ANSWERED',
      facts: { treinos: 'Inferiores; Superiores' },
    });
    const empty = build({ act: moving('2026-12-23', '2026-12-24') });
    await empty.say('passa o de quarta para quinta');
    expect(empty.acted()).toMatchObject({ reply: msg.NO_SESSION_THAT_DAY_MESSAGE });
    expect(crowded.decideAndRun).not.toHaveBeenCalled();
    expect(empty.decideAndRun).not.toHaveBeenCalled();
  });

  it('adianta para hoje um treino da semana que vem, se o dia está livre', async () => {
    const next = session('n', 'Posterior', '2026-12-28');
    const chat = build({ planned: [next], act: moving('2026-12-28', '2026-12-27') });
    await chat.say('quero adiantar o treino de segunda para domingo');
    expect(chat.acted()).toMatchObject({
      status: 'EXECUTED',
      reply: msg.sessionMovedMessage({ title: 'Posterior', day: 'domingo' }, null),
    });
    expect(chat.decideAndRun.mock.calls.at(0)?.at(2)).toMatchObject({
      action: { weekStart: '2026-12-28', assignments: [{ date: '2026-12-27' }] },
    });

    const busy = build({ planned: [LEGS, next], act: moving('2026-12-28', LEGS.date) });
    await busy.say('quero adiantar o treino de segunda para amanhã');
    expect(busy.acted()).toMatchObject({
      status: 'ANSWERED',
      reply: msg.dayTakenMessage('Inferiores', 'amanhã'),
    });
    expect(busy.decideAndRun).not.toHaveBeenCalled();
  });

  it('treino que tinha ficado de fora volta para a semana', async () => {
    const chat = build({
      skipped: [session('c', 'Corrida', '2026-12-21')],
      act: moving('2026-12-21', '2026-12-23'),
    });
    await chat.say('quero fazer a corrida de hoje na quarta');
    expect(chat.acted()).toMatchObject({
      status: 'EXECUTED',
      reply: msg.sessionRestoredMessage('Corrida', 'quarta', null),
    });
  });

  it('peso, caso para a equipe e refeição passam só os fatos, com o alerta à parte', async () => {
    const chat = build({
      act: async (ports) => [
        await ports.recordWeight(82),
        await ports.openCase('Quer trocar de nutricionista.'),
        await ports.flow({ intent: 'FOOD_LOG' }, 'comi paçoca'),
      ],
    });
    await chat.say('pesei 82, comi paçoca e quero trocar de nutricionista');
    expect(chat.acted()).toEqual([
      { status: 'EXECUTED', reply: 'Peso de hoje: 82 kg' },
      { status: 'ESCALATED', reply: null },
      { status: 'INFORMED', reply: '300 kcal', intent: 'FOOD_LOG', alert: 'tem amendoim' },
    ]);
    expect(chat.recordWeight).toHaveBeenCalledWith('u1', 82, NOW);
    expect(chat.openCase).toHaveBeenCalledWith(
      'u1',
      'NO_APPLICABLE_POLICY',
      'TRAINING',
      'Quer trocar de nutricionista.',
      'NORMAL',
    );
    expect(chat.foodChat.logText).toHaveBeenCalledWith('u1', 'comi paçoca', NOW, {
      factsOnly: true,
    });
  });

  it('treino contado vira registro, e sem treino no dia o agente fica sabendo', async () => {
    const chat = build({ act: (ports) => ports.recordWorkout(REPORT) });
    await chat.say('treinei ontem, 50 minutos');
    expect(chat.recordWorkout).toHaveBeenCalledWith(
      'u1',
      REPORT,
      expect.objectContaining({ now: NOW, today: '2026-12-21' }),
    );
    expect(chat.acted()).toEqual({
      status: 'EXECUTED',
      reply:
        'Registrei o seu treino de ontem (Inferiores): 50 minutos. De 0 a 10, quanto foi puxado?',
    });
    chat.recordWorkout.mockResolvedValue(null);
    await chat.say('treinei ontem, 50 minutos');
    expect(chat.acted()).toBeNull();
  });

  it('a lista de compras sai do cardápio de quem pediu', async () => {
    const week = { days: 7, everyOption: false };
    const chat = build({ act: (ports) => ports.shoppingList(week) });
    await chat.say('me passa a lista do mercado');
    expect(chat.shoppingList).toHaveBeenCalledWith('u1', week);
    expect(chat.acted()).toEqual({ status: 'INFORMED', reply: '14 ovos' });
  });

  it('o que não é ação volta como informação, sem outra voz', async () => {
    const chat = build({
      act: (ports) => ports.flow({ intent: 'HUMAN_REVIEW' }, 'e meu plano?'),
    });
    await chat.say('e meu plano?');
    expect(chat.acted()).toEqual({
      status: 'ANSWERED',
      reply: null,
      intent: 'HUMAN_REVIEW',
      facts: {},
    });
    expect(chat.taskIds).toEqual(['safety.detect_risk_signals', 'conversation.route_inbound']);
  });
});

describe('mudança de agenda com confirmação', () => {
  const proposing = () =>
    build({ act: (ports) => ports.flow({ intent: 'SESSION_ADD' }, 'treinar sábado') });

  it('propõe sem mudar nada e só aplica depois do sim', async () => {
    const chat = proposing();
    await chat.say('quero treinar sábado');
    expect(chat.acted()).toMatchObject({
      status: 'ASKED',
      proposal: true,
      reply: expect.stringContaining('Posso incluir Inferiores'),
    });
    expect(chat.decideAndRun).not.toHaveBeenCalled();
    expect(await chat.say('sim')).toMatchObject({ status: 'EXECUTED', reply: ADD.reply });
    expect(chat.decideAndRun).toHaveBeenCalledTimes(1);
    expect(chat.agent.reply).toHaveBeenCalledTimes(1);
  });

  it('o sim vale para a última pergunta, não para uma pendência mais antiga', async () => {
    const chat = proposing();
    chat.store.set(
      'u1:conversation:availability-pending',
      JSON.stringify({ availableWeekdays: ['MON'] }),
    );
    await chat.say('quero treinar sábado');
    expect((await chat.say('sim')).reply).toBe(ADD.reply);
  });

  it('sim enviado antes de a pergunta sair não aplica, e a proposta continua valendo', async () => {
    const chat = proposing();
    const before = Date.now() - 1_000;
    await chat.say('quero treinar sábado');
    chat.agent.reply.mockImplementation(async () => ({
      kind: 'ANSWERED',
      topic: 'TRAINING',
      reply: 'voz do agente',
      needsProfessional: false,
      effects: NOTHING,
    }));
    expect((await chat.say('pode', before)).reply).toBe('voz do agente');
    expect(chat.decideAndRun).not.toHaveBeenCalled();
    expect((await chat.say('pode', Date.now())).reply).toBe(ADD.reply);
  });

  it('com não, nada muda', async () => {
    const chat = proposing();
    await chat.say('quero treinar sábado');
    expect(await chat.say('não')).toMatchObject({ reply: msg.SCHEDULE_PROPOSAL_KEPT_MESSAGE });
    expect(chat.decideAndRun).not.toHaveBeenCalled();
  });

  it('a proposta só vale para a mensagem seguinte', async () => {
    const chat = proposing();
    await chat.say('quero treinar sábado');
    chat.agent.reply.mockImplementation(async () => ({
      kind: 'ANSWERED',
      topic: 'TRAINING',
      reply: 'voz do agente',
      needsProfessional: false,
      effects: NOTHING,
    }));
    await chat.say('quanto tempo dura?');
    expect((await chat.say('sim')).reply).toBe('voz do agente');
    expect(chat.decideAndRun).not.toHaveBeenCalled();
  });

  it('se a semana mudou depois da pergunta, não aplica e pede de novo', async () => {
    const chat = proposing();
    await chat.say('quero treinar sábado');
    chat.week.planned = [LEGS, CHEST, session('d', 'Corrida', '2026-12-26')];
    expect(await chat.say('sim')).toMatchObject({ reply: msg.SCHEDULE_PROPOSAL_STALE_MESSAGE });
    expect(chat.decideAndRun).not.toHaveBeenCalled();
  });
});
