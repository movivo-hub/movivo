import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';

import { DEFAULT_PAIN_RULES } from '../coaching/safety/sentinel-rules';
import { eatingCareViolations } from '../planning/tasks/eating-care';
import * as msg from './messages';
import { ConversationOrchestrator } from './orchestrator.service';

type Classify = Record<string, unknown> & { intent: string };

function fakeRedis() {
  const store = new Map<string, string>();
  return {
    store,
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

function build(options: {
  classify: Classify;
  risk?: { kind: string; evidence: string }[];
  slices?: Record<string, unknown>;
  executions?: { id: string; status: string; performedOn: string; title: string | null }[];
  week?: ({ id: string; key: string; title: string; date: string; slot: string } & Record<
    string,
    unknown
  >)[];
  failAnswers?: boolean;
  schedule?: Record<string, unknown> | Record<string, unknown>[];
  verdict?: string;
  mealAnswer?: { status: string; messages: string[] } | null;
}) {
  const redis = fakeRedis();
  const calls: string[] = [];
  const inputs: { id: string; input: Record<string, unknown> }[] = [];
  const runner = {
    run: vi.fn(async (task: { id: string }, input: Record<string, unknown>) => {
      calls.push(task.id);
      inputs.push({ id: task.id, input });
      if (task.id === 'safety.detect_risk_signals')
        return { output: { signals: options.risk ?? [] } };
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
      if (task.id === 'training.schedule_request' && options.schedule) {
        const next = Array.isArray(options.schedule)
          ? (options.schedule.shift() as Record<string, unknown>)
          : options.schedule;
        return { output: { move: null, ...next } };
      }
      if (options.failAnswers) throw new Error('modelo indisponível');
      return { output: { reply: `resposta de ${task.id}`, needsProfessional: false } };
    }),
  };
  const openCase = vi.fn(async () => undefined);
  const finish = vi.fn(async () => ({}));
  const raise = vi.fn(async (..._args: unknown[]) => undefined);
  const decideAndRun = vi.fn(
    async (..._args: unknown[]) =>
      ({ verdict: options.verdict ?? 'EXECUTE', reasons: [] }) as Record<string, unknown>,
  );
  const commands = {
    rescheduleWeek: vi.fn(),
    recordConstraint: vi.fn(),
    addSession: vi.fn(),
    changeRoutine: vi.fn(),
  };
  const o = Object.create(ConversationOrchestrator.prototype) as Record<string, unknown>;
  Object.assign(o, {
    flags: { current: async () => DEFAULT_BEHAVIOR_FLAGS },
    redis,
    keys: { forUser: (...parts: string[]) => parts.join(':') },
    runner,
    state: {
      read: vi.fn(async () => ({
        slices: { identity: { timezone: 'America/Sao_Paulo' }, safety: [], ...options.slices },
      })),
    },
    methodology: { render: vi.fn() },
    policies: { sentinel: vi.fn(async () => ({ pain: DEFAULT_PAIN_RULES, bySignal: {} })) },
    safety: { raise },
    forbiddenTopics: { evaluate: vi.fn(async () => null) },
    faq: { match: vi.fn(async () => null) },
    guardrails: { evaluate: vi.fn(async () => []) },
    retrieval: null,
    links: {
      shortUrl: vi.fn(async () => 'https://movivo/hoje/x'),
      current: vi.fn(async () => ({
        day: 'https://movivo/hoje/x',
        reassessment: null,
        checkIn: null,
      })),
    },
    executions: { finish },
    executor: { decideAndRun },
    foodChat: {
      answerPhotoCheck: vi.fn(async () => null),
      answerMealQuestion: vi.fn(async () => options.mealAnswer ?? null),
    },
    commands,
    schedule: {
      proposeWeek: vi.fn(async () => null),
      extraSessionsInWeek: vi.fn(async () => 0),
    },
    observations: { record: vi.fn() },
    queues: { enqueue: vi.fn() },
    openCase,
    logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn() },
    db: {
      runAsUser: vi.fn(async (_u: string, _r: string, fn: (tx: unknown) => unknown) => {
        const chain: Record<string, unknown> = {};
        for (const m of ['select', 'from', 'leftJoin', 'innerJoin', 'where', 'orderBy']) {
          chain[m] = () => chain;
        }
        chain.limit = async () => options.executions ?? [];
        chain.then = (resolve: (rows: unknown) => unknown) => resolve(options.week ?? []);
        return fn(chain);
      }),
    },
  });
  const handle = (text: string, messageIds = [`m-${Math.random()}`]) =>
    (
      o as unknown as {
        handle: (input: unknown) => Promise<{ status: string; reply: string | null }>;
      }
    ).handle.call(o, {
      userId: 'u1',
      text,
      messageIds,
      correlationId: 'c1',
      now: new Date('2026-11-25T23:00:00Z'),
    });
  const situationOf = (taskId: string) =>
    inputs.filter((i) => i.id === taskId).map((i) => i.input.situation as Record<string, unknown>);
  const answerFoodPhoto = (question: string, foods: string[]) =>
    (
      o as unknown as {
        answerFoodPhoto: (u: string, q: string, f: string[], n: Date) => Promise<string>;
      }
    ).answerFoodPhoto.call(o, 'u1', question, foods, new Date('2026-11-25T23:00:00Z'));
  const leaveWithoutAnswer = () =>
    ConversationOrchestrator.prototype.leftWithoutAnswer.call(o as never, 'u1');
  return {
    handle,
    leaveWithoutAnswer,
    answerFoodPhoto,
    calls,
    openCase,
    finish,
    raise,
    redis,
    decideAndRun,
    situationOf,
    commands,
    inputs,
  };
}

describe('mensagem entregue de novo', () => {
  it('já respondida, não é respondida outra vez', async () => {
    const { handle, calls } = build({ classify: { intent: 'LINK_REQUEST' } });
    expect((await handle('me manda o link', ['m1'])).reply).toContain('https://movivo/hoje/x');
    const asked = calls.length;
    expect(await handle('me manda o link', ['m1'])).toEqual({ status: 'DUPLICATE', reply: null });
    expect(calls).toHaveLength(asked);
    expect((await handle('o link e a dieta', ['m1', 'm2'])).status).not.toBe('DUPLICATE');
  });

  it('se a primeira vez caiu no meio, a segunda responde', async () => {
    const { handle, redis } = build({ classify: { intent: 'LINK_REQUEST' } });
    redis.get.mockRejectedValueOnce(new Error('redis fora'));
    await expect(handle('me manda o link', ['m1'])).rejects.toThrow('redis fora');
    expect((await handle('me manda o link', ['m1'])).reply).toContain('https://movivo/hoje/x');
  });

  it('sem resposta depois de todas as tentativas, a equipe recebe um caso', async () => {
    const { leaveWithoutAnswer, openCase } = build({ classify: { intent: 'LINK_REQUEST' } });
    await leaveWithoutAnswer();
    expect(openCase).toHaveBeenCalledWith(
      'u1',
      'NO_APPLICABLE_POLICY',
      'GENERAL',
      expect.stringContaining('sem resposta'),
      'HIGH',
      { source: 'WHATSAPP', cause: 'LEFT_WITHOUT_ANSWER' },
    );
  });
});

describe('segurança no chat', () => {
  it('reação alérgica: o especialista de saúde escreve, com SAMU 192 obrigatório', async () => {
    const { handle, situationOf } = build({ classify: { intent: 'PAIN_OR_SYMPTOM' } });
    const result = await handle(
      'Sou alérgica a camarão. Comi um risoto que acho que tinha frutos do mar e minha garganta está coçando um pouco',
    );
    expect(result.status).toBe('EMERGENCY');
    expect(result.reply).toBe('resposta de medical.answer_question');
    expect(situationOf('medical.answer_question')[0]).toMatchObject({
      kind: 'ALLERGIC_REACTION',
      mustInclude: ['192'],
    });
  });

  it('se o especialista falhar, sai o texto de reserva (o aluno nunca fica sem resposta)', async () => {
    const { handle } = build({ classify: { intent: 'PAIN_OR_SYMPTOM' }, failAnswers: true });
    const result = await handle('comi amendoim e meus lábios incharam, a garganta está coçando');
    expect(result.reply).toBe(msg.ALLERGY_EMERGENCY_MESSAGE);
  });

  it('pressão 14 por 9: o especialista recebe os valores e escreve a orientação', async () => {
    const { handle, situationOf } = build({ classify: { intent: 'HEALTH_QUESTION' } });
    const result = await handle('Minha pressão estava 14 por 9 hoje de manhã. Posso treinar?');
    expect(result.reply).toBe('resposta de medical.answer_question');
    expect(situationOf('medical.answer_question')[0]).toMatchObject({
      kind: 'HIGH_BLOOD_PRESSURE',
      facts: { systolic: 140, diastolic: 90 },
    });
  });

  it('"Peito" (o treino) não dispara emergência, mesmo que o detector sugira', async () => {
    const { handle } = build({
      classify: { intent: 'LINK_REQUEST' },
      risk: [{ kind: 'CHEST_PAIN', evidence: 'Peito' }],
    });
    const result = await handle('Peito, enviar link');
    expect(result.status).not.toBe('EMERGENCY');
    expect(result.reply).toContain('https://movivo/hoje/x');
  });

  it('dor no peito real: mensagem de emergência uma vez, depois o especialista de saúde', async () => {
    const { handle, situationOf } = build({ classify: { intent: 'PAIN_OR_SYMPTOM' } });
    const first = await handle('bateu uma dor no meu peito e o coração está batendo muito forte');
    expect(first.status).toBe('EMERGENCY');
    await handle('ainda dói no peito um pouco, é mais no coração mesmo');
    const [alert, followUp] = situationOf('medical.answer_question');
    expect(alert).toMatchObject({ kind: 'EMERGENCY', mustInclude: ['192'] });
    expect(followUp).toBeUndefined();
  });
});

describe('dor, luto e revisão humana', () => {
  it('dor contada no chat vai ao especialista de recuperação e o link vai junto', async () => {
    const { handle, calls } = build({ classify: { intent: 'PAIN_OR_SYMPTOM' } });
    const result = await handle(
      'na verdade doeu o abdômen, não foi a lombar. posso continuar? pode me mandar link do treino',
    );
    expect(calls).toContain('recovery.answer_pain');
    expect(result.reply).not.toBe(msg.PAIN_MESSAGE);
    expect(result.reply).toContain('https://movivo/hoje/x');
  });

  it('luto acolhe antes de qualquer agenda', async () => {
    const { handle, calls } = build({
      classify: { intent: 'UNAVAILABILITY', availableWeekdays: null },
    });
    const result = await handle('Hoje provavelmente não vou treinar também, minha vó faleceu.');
    expect(calls).toContain('habits.answer_question');
    expect(result.reply).not.toBe(msg.ASK_AVAILABLE_DAYS_MESSAGE);
  });

  it('"Perfeito, combinado." classificado como revisão humana não abre caso nem congela', async () => {
    const { handle, openCase } = build({ classify: { intent: 'HUMAN_REVIEW' } });
    const result = await handle('Perfeito, combinado.');
    expect(result.reply).not.toBe(msg.HUMAN_REVIEW_MESSAGE);
    expect(openCase).not.toHaveBeenCalled();
  });

  it('pedido explícito de falar com uma pessoa abre a revisão humana', async () => {
    const { handle, openCase, situationOf } = build({ classify: { intent: 'HUMAN_REVIEW' } });
    await handle('quero falar com um profissional sobre o meu treino');
    expect(openCase).toHaveBeenCalled();
    expect(situationOf('conversation.answer_question')[0]).toMatchObject({
      kind: 'HUMAN_REVIEW_OPENED',
    });
  });
});

describe('cumprimento e relato de treino', () => {
  it('cumprimento: o especialista responde; apresentação só no primeiro contato', async () => {
    const { handle, situationOf } = build({ classify: { intent: 'GREETING' } });
    await handle('Olá');
    await handle('Boa noite, tudo bem?');
    const [first, second] = situationOf('conversation.answer_question');
    expect(first).toMatchObject({ kind: 'GREETING', facts: { firstContact: true } });
    expect(second).toMatchObject({ kind: 'GREETING', facts: { firstContact: false } });
  });

  it('"esqueci de finalizar, durou 45 minutos" fecha o treino aberto pelo chat', async () => {
    const { handle, finish } = build({
      classify: { intent: 'RECORD_UPDATE' },
      executions: [
        { id: 'e1', status: 'IN_PROGRESS', performedOn: '2026-11-25', title: 'Corpo inteiro A' },
      ],
    });
    const result = await handle(
      'Esqueci de finalizar o treino de hoje no link, fiz tudo e durou uns 45 minutos',
    );
    expect(finish).toHaveBeenCalledWith(
      'u1',
      'e1',
      expect.objectContaining({ status: 'COMPLETED', durationMinutes: 45 }),
      expect.any(Date),
    );
    expect(result.reply).toBe(
      msg.workoutClosedMessage(
        { id: 'e1', title: 'Corpo inteiro A', performedOn: '2026-11-25' },
        '2026-11-25',
        45,
      ),
    );
  });

  it('treino aberto sem duração: pergunta e fecha com a resposta', async () => {
    const { handle, finish } = build({
      classify: { intent: 'WORKOUT_REPORT' },
      executions: [{ id: 'e1', status: 'IN_PROGRESS', performedOn: '2026-11-25', title: null }],
    });
    expect((await handle('Opa, na verdade esqueci de finalizar o treino')).reply).toBe(
      msg.workoutOpenMessage({ id: 'e1', title: null, performedOn: '2026-11-25' }, '2026-11-25'),
    );
    await handle('50 minutos');
    expect(finish).toHaveBeenCalledWith(
      'u1',
      'e1',
      expect.objectContaining({ durationMinutes: 50 }),
      expect.any(Date),
    );
  });

  it('treino já fechado hoje: o treinador comenta, sem mandar link', async () => {
    const { handle, calls } = build({
      classify: { intent: 'WORKOUT_REPORT' },
      executions: [{ id: 'e1', status: 'COMPLETED', performedOn: '2026-11-25', title: 'Pernas A' }],
    });
    const result = await handle('Acabei de terminar o treino de hoje, foi muito bom');
    expect(calls).toContain('training.answer_question');
    expect(result.reply).not.toContain('Registre aqui');
  });

  it('relato série a série: o link sai uma vez, depois o treinador responde', async () => {
    const { handle, calls } = build({ classify: { intent: 'WORKOUT_REPORT' }, executions: [] });
    expect((await handle('supino sentado 15kg 12 repetições')).reply).toContain('Registre aqui');
    const second = await handle('leg press 40kg 12rep, 50kg 12rep');
    expect(second.reply).not.toContain('Registre aqui');
    expect(calls).toContain('training.answer_question');
  });
});

describe('agenda', () => {
  it('"hoje quero fazer o treino B": troca de dia com o treino de hoje, sem tirar nada', async () => {
    const { handle, decideAndRun } = build({
      classify: { intent: 'SESSION_MOVE', moveSession: 'o treino B', moveTo: 'hoje' },
      week: [
        { id: 's1', key: 'LOWER_A', title: 'Inferiores A', date: '2026-11-25', slot: 'MORNING' },
        { id: 's2', key: 'B', title: 'Treino B', date: '2026-11-27', slot: 'MORNING' },
      ],
    });
    const result = await handle('hoje quero fazer o treino B do meu protocolo');
    expect(decideAndRun).toHaveBeenCalledWith(
      'u1',
      'conversation.move_session',
      expect.objectContaining({
        action: expect.objectContaining({
          assignments: [
            { planSessionKey: 'B', date: '2026-11-25', slot: 'MORNING' },
            { planSessionKey: 'LOWER_A', date: '2026-11-27', slot: 'MORNING' },
          ],
          dropped: [],
        }),
      }),
      expect.any(Function),
    );
    expect(result.reply).toBe(
      msg.sessionMovedMessage(
        { title: 'Treino B', day: 'hoje' },
        { title: 'Inferiores A', day: 'sexta' },
      ),
    );
  });

  it('reorganizar a semana pede confirmação dos dias antes de mexer', async () => {
    const { handle, decideAndRun } = build({
      classify: { intent: 'UNAVAILABILITY', availableWeekdays: ['WED', 'THU', 'FRI'] },
    });
    const ask = await handle('essa semana só consigo quarta, quinta e sexta');
    expect(ask.reply).toBe(msg.confirmAvailabilityMessage('quarta, quinta e sexta'));
    expect(decideAndRun).not.toHaveBeenCalled();
    await handle('sim');
    expect(decideAndRun).toHaveBeenCalled();
  });
});

describe('falha ao gravar o alerta', () => {
  it('a orientação de segurança sai mesmo se o banco recusar o sinal', async () => {
    const { handle, raise } = build({ classify: { intent: 'PAIN_OR_SYMPTOM' } });
    raise.mockRejectedValueOnce(new Error('check constraint'));
    const result = await handle('comi amendoim e meus lábios incharam, a garganta está coçando');
    expect(result.status).toBe('EMERGENCY');
    expect(result.reply).toBeTruthy();
  });
});

describe('luto não é crise', () => {
  it('detector marca sofrimento num luto: acolhimento, não a mensagem do CVV', async () => {
    const { handle, calls } = build({
      classify: { intent: 'UNAVAILABILITY' },
      risk: [{ kind: 'MENTAL_DISTRESS', evidence: 'minha vó faleceu' }],
    });
    const result = await handle('Hoje não vou treinar, minha vó faleceu.');
    expect(result.reply).not.toBe(msg.MENTAL_DISTRESS_MESSAGE);
    expect(calls).toContain('habits.answer_question');
  });

  it('ideação escrita continua indo para a mensagem de crise', async () => {
    const { handle, situationOf } = build({ classify: { intent: 'MOTIVATION' } });
    await handle('não quero mais viver, penso em acabar com tudo');
    expect(situationOf('medical.answer_question')[0]).toMatchObject({
      kind: 'MENTAL_DISTRESS',
      mustInclude: ['188', '192'],
    });
  });
});

describe('sinais ligados à alimentação', () => {
  it.each([
    ['escrito na mensagem', 'depois que como eu provoco vomito', []],
    [
      'percebido pelo detector',
      'fico com tanta culpa que preciso me livrar de tudo',
      [{ kind: 'EATING_DISORDER_SIGNS', evidence: 'preciso me livrar de tudo' }],
    ],
  ])('%s: marca urgente e a resposta oferece a equipe', async (_how, text, risk) => {
    const { handle, raise, situationOf } = build({ classify: { intent: 'QUESTION' }, risk });
    const result = await handle(text);
    expect(result).toMatchObject({ status: 'ESCALATED', guarded: true });
    expect(raise.mock.calls[0]?.[1]).toEqual([
      expect.objectContaining({ kind: 'EATING_DISORDER_SIGNS', severity: 'URGENT' }),
    ]);
    expect(situationOf('medical.answer_question')).toEqual([
      { kind: 'EATING_DISORDER_SIGNS', facts: {}, mustInclude: ['equipe'] },
    ]);
  });

  it.each(['quero sim, pode ser', 'sim', 'Quero conversar'])(
    'aceitou a conversa ("%s"): o pedido chega à equipe',
    async (yes) => {
      const { handle, openCase } = build({ classify: { intent: 'QUESTION' } });
      await handle('depois que como eu provoco vomito');
      expect(await handle(yes)).toMatchObject({
        status: 'ESCALATED',
        reply: msg.TEAM_CONTACT_MESSAGE,
        guarded: true,
      });
      expect(openCase).toHaveBeenCalledWith(
        'u1',
        'STUDENT_REVIEW_REQUEST',
        'NUTRITION',
        expect.stringContaining('aceitou conversar'),
        'HIGH',
      );
    },
  );

  it.each(['não, obrigada', 'quero um lanche'])(
    '"%s" depois da oferta não abre pedido',
    async (text) => {
      const { handle, openCase } = build({ classify: { intent: 'TRAINING_QUESTION' } });
      await handle('depois que como eu provoco vomito');
      await handle(text);
      expect(openCase).not.toHaveBeenCalled();
    },
  );

  it('sem modelo, a mensagem de reserva também oferece a equipe e não dá nome ao quadro', async () => {
    const { handle } = build({ classify: { intent: 'QUESTION' }, failAnswers: true });
    const { reply } = await handle('depois que como eu provoco vomito');
    expect(reply).toBe(msg.EATING_CARE_MESSAGE);
    expect(eatingCareViolations('reply', msg.EATING_CARE_MESSAGE)).toEqual([]);
  });
});

describe('treino citado só no texto', () => {
  it('"hoje quero fazer o treino B" sem os campos do modelo: lê do texto e muda o B para hoje', async () => {
    const { handle, decideAndRun } = build({
      classify: { intent: 'SESSION_MOVE', moveSession: null, moveTo: null },
      week: [{ id: 's9', key: 'B', title: 'Treino B', date: '2026-11-29', slot: 'ANY' }],
    });
    const result = await handle('hoje quero fazer o treino B do meu protocolo');
    expect(decideAndRun).toHaveBeenCalled();
    expect(result.reply).toMatch(/Treino B ficou para hoje/);
  });
});

describe('treino a mais e mudança de rotina (pedido real do beta, 2026-11-05)', () => {
  const availability = {
    kind: 'AVAILABILITY',
    windows: ['MON', 'TUE', 'WED', 'THU'].map((weekday) => ({
      weekday,
      slot: 'MORNING',
      maxMinutes: 60,
    })),
    variesWeekly: false,
    maxSessionsPerWeek: 4,
  };

  it('treino a mais: o treinador escolhe e a ação ADD_SESSION passa pela política', async () => {
    const { handle, decideAndRun, inputs } = build({
      classify: { intent: 'SESSION_ADD', moveSession: 'superior', moveTo: 'sábado' },
      slices: { availability: [availability] },
      schedule: {
        decision: 'ADD_THIS_WEEK',
        add: { planSessionKey: 'B', date: '2026-11-28' },
        routine: null,
        reply: 'Incluí o Superiores no sábado; ele já aparece no link do dia.',
        rationale: 'Superior não atrapalha a recuperação das pernas.',
      },
    });
    const result = await handle('dá pra fazer mais um treino de superior no sábado?');
    expect(result).toMatchObject({
      status: 'EXECUTED',
      reply: 'Incluí o Superiores no sábado; ele já aparece no link do dia.',
    });
    const request = inputs.find((i) => i.id === 'training.schedule_request')?.input;
    expect(request?.request).toBe('EXTRA_THIS_WEEK');
    const [, taskId, proposal, , options] = decideAndRun.mock.calls[0] ?? [];
    expect(taskId).toBe('conversation.add_session');
    expect((proposal as { action: unknown }).action).toMatchObject({
      type: 'ADD_SESSION',
      planSessionKey: 'B',
      date: '2026-11-28',
      slot: 'ANY',
    });
    expect(options).toEqual({ extraSessionsThisWeek: 0 });
  });

  it('acima do limite da semana, a política segura e a resposta não finge que incluiu', async () => {
    const { handle } = build({
      classify: { intent: 'SESSION_ADD' },
      verdict: 'ESCALATE',
      schedule: {
        decision: 'ADD_THIS_WEEK',
        add: { planSessionKey: 'B', date: '2026-11-28' },
        routine: null,
        reply: 'Incluí o treino no sábado.',
        rationale: 'x x x x x',
      },
    });
    const result = await handle('quero treinar mais um dia essa semana');
    expect(result.reply).not.toBe('Incluí o treino no sábado.');
  });

  it('mudança de rotina: grava a sexta e a corrida, sem prometer levar ao profissional', async () => {
    const { handle, decideAndRun, commands } = build({
      classify: { intent: 'ROUTINE_CHANGE' },
      slices: {
        availability: [availability],
        training: { modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE' }] },
      },
      schedule: {
        decision: 'CHANGE_ROUTINE',
        add: null,
        routine: {
          weekdays: ['MON', 'TUE', 'WED', 'THU', 'FRI'],
          sessionMinutes: null,
          daysPerWeek: null,
          slot: null,
          addModality: { modality: 'RUNNING', level: 'BEGINNER' },
          instruction: 'Sexta: corrida leve de cerca de 5 km e core; no máximo 60 min no total.',
        },
        reply: 'Fechado: a sexta entra com corrida e abdômen. Estou refazendo seu protocolo.',
        rationale: 'Pedido fixo da aluna.',
      },
    });
    const result = await handle(
      'na hora do cadastro coloquei 4 dias, consigo incluir sexta também? corrida e abdômen, no máximo 1h',
    );
    expect(result.status).toBe('EXECUTED');
    const [, taskId, proposal, run] = decideAndRun.mock.calls[0] ?? [];
    expect(taskId).toBe('conversation.change_routine');
    const action = (proposal as { action: { constraint: { windows: { weekday: string }[] } } })
      .action;
    expect(action.constraint.windows.map((w) => w.weekday)).toContain('FRI');
    await (run as (tx: unknown, id: string) => Promise<unknown>)({}, 'd1');
    expect(commands.changeRoutine).toHaveBeenCalledWith(
      {},
      'u1',
      action,
      {
        addModality: { modality: 'RUNNING', level: 'BEGINNER', wantsToStart: true },
        removeModalities: [],
        goal: null,
        venues: [],
        instruction: 'Sexta: corrida leve de cerca de 5 km e core; no máximo 60 min no total.',
      },
      expect.any(String),
    );
  });

  it('corrida avulsa fora do plano: só a orientação do treinador, nada muda', async () => {
    const { handle, decideAndRun } = build({
      classify: { intent: 'SESSION_ADD' },
      schedule: {
        decision: 'FREE_ACTIVITY',
        add: null,
        routine: null,
        reply: 'Pode correr 5 km leve amanhã. Quer que a corrida entre na sua rotina?',
        rationale: 'Corrida não está no plano.',
      },
    });
    const result = await handle('amanhã queria correr 5 km, pode?');
    expect(result.reply).toBe(
      'Pode correr 5 km leve amanhã. Quer que a corrida entre na sua rotina?',
    );
    expect(decideAndRun).not.toHaveBeenCalled();
  });
});

describe('laços da bateria 2 (2026-11-26)', () => {
  const PLANNED = {
    status: 'PLANNED',
    modality: 'STRENGTH',
    content: { modality: 'STRENGTH', exercises: [] },
  };

  it('Igor: pedido sem treino claro vai ao treinador, e o "1" volta para ele (sem pergunta fixa)', async () => {
    const { handle, calls, inputs, decideAndRun } = build({
      classify: { intent: 'SESSION_MOVE', moveSession: 'treino de peito', moveTo: 'hoje' },
      week: [
        {
          id: 's1',
          key: 'LOWER_B',
          title: 'Inferior B',
          date: '2026-11-28',
          slot: 'EVENING',
          ...PLANNED,
        },
      ],
      schedule: [
        {
          decision: 'CLARIFY',
          add: null,
          routine: null,
          reply: 'Nesta semana só falta o Inferior B, no sábado. Quer fazer ele hoje?',
          rationale: 'O treino de peito já foi feito nesta semana.',
        },
        {
          decision: 'MOVE_THIS_WEEK',
          add: null,
          routine: null,
          move: { planSessionKey: 'LOWER_B', fromDate: '2026-11-28', toDate: '2026-11-25' },
          reply: 'Fechado: o Inferior B ficou para hoje e o link já abre ele.',
          rationale: 'O aluno confirmou.',
        },
      ],
    });
    const first = await handle(
      'Eu treinei costas ontem então hoje teria q iniciar com o treino de peito',
    );
    expect(first.reply).toBe('Nesta semana só falta o Inferior B, no sábado. Quer fazer ele hoje?');
    expect(first.reply).not.toMatch(/Qual treino você quer mudar de dia/);
    const classifications = calls.filter((c) => c === 'conversation.classify_inbound').length;
    const second = await handle('1');
    expect(calls.filter((c) => c === 'conversation.classify_inbound').length).toBe(classifications);
    const requests = inputs.filter((i) => i.id === 'training.schedule_request');
    expect(requests.map((r) => r.input.request)).toEqual(['MOVE', 'MOVE']);
    expect(requests[1]?.input.clarificationsAsked).toBe(1);
    expect(second.reply).toBe('Fechado: o Inferior B ficou para hoje e o link já abre ele.');
    const [, taskId, proposal] = decideAndRun.mock.calls[0] ?? [];
    expect(taskId).toBe('conversation.move_session');
    expect((proposal as { action: { assignments: unknown[] } }).action.assignments).toEqual([
      { planSessionKey: 'LOWER_B', date: '2026-11-25', slot: 'EVENING' },
    ]);
  });

  it('Gustavo: "descanso amanhã em vez de sexta" leva o treino de amanhã para sexta', async () => {
    const { handle, decideAndRun } = build({
      classify: { intent: 'SESSION_MOVE', moveSession: 'descanso', moveTo: 'amanhã' },
      week: [
        {
          id: 's1',
          key: 'PUSH_A',
          title: 'Empurrar A',
          date: '2026-11-26',
          slot: 'ANY',
          ...PLANNED,
        },
        { id: 's2', key: 'LEGS_B', title: 'Pernas B', date: '2026-11-28', slot: 'ANY', ...PLANNED },
      ],
      schedule: {
        decision: 'MOVE_THIS_WEEK',
        add: null,
        routine: null,
        move: { planSessionKey: 'PUSH_A', fromDate: '2026-11-26', toDate: '2026-11-27' },
        reply: 'Fechado: amanhã é descanso e o Empurrar A foi para sexta.',
        rationale: 'Noite mal dormida.',
      },
    });
    const result = await handle(
      'Léo eu estou muito cansado não dormi direito essa noite, vc pode dar o descanso amanhã ao invés de sexta',
    );
    expect(result.reply).toBe('Fechado: amanhã é descanso e o Empurrar A foi para sexta.');
    expect(result.reply).not.toMatch(/já está marcado/);
    const [, , proposal] = decideAndRun.mock.calls[0] ?? [];
    expect((proposal as { action: { assignments: unknown[] } }).action.assignments).toEqual([
      { planSessionKey: 'PUSH_A', date: '2026-11-27', slot: 'ANY' },
    ]);
  });

  it('treino aberto: a duração é perguntada uma vez; depois o treinador conversa', async () => {
    const open = { id: 'e1', title: 'Membros Inferiores A', performedOn: '2026-11-24' };
    const { handle, situationOf } = build({
      classify: { intent: 'WORKOUT_REPORT' },
      executions: [{ ...open, status: 'IN_PROGRESS' }],
    });
    const question = msg.workoutOpenMessage(open, '2026-11-25');
    expect((await handle('To começando a fazer mobilidade')).reply).toBe(question);
    const second = await handle('O treino foi muito bom mesmo com o cansaço, gostei deste dia');
    expect(second.reply).not.toBe(question);
    expect(situationOf('training.answer_question').at(-1)).toMatchObject({
      kind: 'OPEN_WORKOUT',
      facts: { workout: 'de ontem (Membros Inferiores A)' },
    });
  });

  it('treino aberto e "hoje não consegui realizar o treino": encerra como não feito', async () => {
    const { handle, finish } = build({
      classify: { intent: 'WORKOUT_REPORT' },
      executions: [{ id: 'e1', status: 'IN_PROGRESS', performedOn: '2026-11-25', title: null }],
    });
    const result = await handle('Hoje n consegui realizar o treino');
    expect(finish).toHaveBeenCalledWith(
      'u1',
      'e1',
      expect.objectContaining({ status: 'ABANDONED', durationMinutes: null }),
      expect.any(Date),
    );
    expect(result.reply).toBe(
      msg.workoutAbandonedMessage(
        { id: 'e1', title: null, performedOn: '2026-11-25' },
        '2026-11-25',
      ),
    );
  });

  const strengthWeek = [
    {
      id: 's1',
      key: 'UPPER_A',
      title: 'Superior A',
      date: '2026-11-27',
      slot: 'ANY',
      ...PLANNED,
      content: {
        modality: 'STRENGTH',
        exercises: [
          { exerciseId: 'x1', name: 'Supino Reto (Barra)' },
          { exerciseId: 'x2', name: 'Elevação Lateral (Halter)' },
        ],
      },
    },
  ];

  it('exercício fora do plano: a pergunta fixa sai uma vez, depois o treinador responde', async () => {
    const { handle, situationOf } = build({
      classify: { intent: 'EXERCISE_SWAP', exerciseMention: 'agachamento smith' },
      week: strengthWeek,
    });
    const first = await handle('pode trocar o agachamento smith?');
    expect(first.reply).toMatch(/^Não encontrei agachamento smith/);
    const second = await handle('pode trocar o agachamento smith no protocolo então');
    expect(second.reply).not.toMatch(/^Não encontrei/);
    expect(situationOf('training.answer_question').at(-1)).toMatchObject({
      kind: 'SWAP_NOT_IN_PLAN',
    });
  });

  it('dúvida de técnica que caiu na troca vai direto ao treinador', async () => {
    const { handle, calls } = build({
      classify: { intent: 'EXERCISE_SWAP', exerciseMention: 'barra fixa com peso' },
      week: strengthWeek,
    });
    const result = await handle('como faço para progredir na barra fixa com peso?');
    expect(result.reply).not.toMatch(/^Não encontrei/);
    expect(calls).toContain('training.answer_question');
  });

  it('relato de troca já feita ("fiz X no lugar dessa") não vira oferta de troca', async () => {
    const { handle, redis, calls } = build({
      classify: { intent: 'EXERCISE_SWAP', exerciseMention: 'cadeira flexora unilateral' },
      week: strengthWeek,
    });
    redis.store.set(
      'u1:conversation:swap-pending',
      JSON.stringify({
        planSessionKey: 'LOWER_A',
        fromExerciseId: 'x9',
        fromName: 'Coice no Cabo em Pé',
        toExerciseId: 'x10',
        toName: 'Coice (Máquina)',
        reason: 'OTHER',
        why: 'mesma musculatura',
      }),
    );
    const result = await handle('Okk, fiz cadeira flexora unilateral no lugar dessa');
    expect(result.reply).not.toMatch(/Posso trocar|Você pediu/);
    expect(calls).toContain('training.answer_question');
    expect(redis.store.has('u1:conversation:swap-pending')).toBe(false);
  });

  it('"vou optar pelo terra romeno mesmo" encerra a oferta pendente', async () => {
    const { handle, redis } = build({ classify: { intent: 'EXERCISE_SWAP' } });
    redis.store.set(
      'u1:conversation:swap-pending',
      JSON.stringify({
        planSessionKey: 'LOWER_A',
        fromExerciseId: 'x1',
        fromName: 'Levantamento Terra Romeno (Halter)',
        toExerciseId: 'x2',
        toName: 'Levantamento Terra Romeno Unilateral (Halter)',
        reason: 'OTHER',
        why: 'mesma musculatura',
      }),
    );
    const result = await handle('vou optar pelo terra romeno mesmo');
    expect(result.reply).toBe(msg.SWAP_DECLINED_MESSAGE);
  });

  it('pergunta sobre a troca oferecida ("qual das duas?") vai ao treinador, sem repetir a oferta', async () => {
    const { handle, redis, situationOf } = build({ classify: { intent: 'TRAINING_QUESTION' } });
    redis.store.set(
      'u1:conversation:swap-pending',
      JSON.stringify({
        planSessionKey: 'LOWER_A',
        fromExerciseId: 'x1',
        fromName: 'Levantamento Terra Romeno (Halter)',
        toExerciseId: 'x2',
        toName: 'Levantamento Terra Romeno Unilateral (Halter)',
        reason: 'OTHER',
        why: 'mesma musculatura',
      }),
    );
    const result = await handle('qual das duas você acha melhor?');
    expect(result.reply).not.toMatch(/^Posso trocar/);
    expect(situationOf('training.answer_question').at(-1)).toMatchObject({ kind: 'PENDING_SWAP' });
  });
});

describe('refeição perguntada e foto com dúvida', () => {
  it('a resposta à pergunta da refeição registra antes de qualquer classificação', async () => {
    const { handle, calls } = build({
      classify: { intent: 'GREETING' },
      mealAnswer: { status: 'LOGGED', messages: ['Registrei seu almoço', 'Boa'] },
    });
    const result = await handle('almoço');
    expect(result).toMatchObject({ status: 'INFORMED', intent: 'FOOD_LOG' });
    expect(result.reply).toMatch(/^Registrei seu almoço[\s\S]+Boa$/);
    expect(calls).not.toContain('conversation.classify_inbound');
  });

  it('com a próxima pergunta junto, fica como pergunta', async () => {
    const { handle } = build({
      classify: { intent: 'GREETING' },
      mealAnswer: { status: 'ASKED', messages: ['Registrei', 'Qual refeição é essa?'] },
    });
    expect((await handle('1')).status).toBe('ASKED');
  });

  it('foto com dúvida vai para a nutricionista com os alimentos vistos', async () => {
    const { answerFoodPhoto, inputs } = build({ classify: { intent: 'GREETING' } });
    expect(await answerFoodPhoto('posso comer isso?', ['arroz (cerca de 150 g)'])).toBe(
      'resposta de nutrition.answer_question',
    );
    expect(inputs.find((i) => i.id === 'nutrition.answer_question')?.input.message).toBe(
      'posso comer isso?\n(Foto enviada pelo aluno. Alimentos vistos: arroz (cerca de 150 g).)',
    );
  });

  it('foto sem legenda pergunta a opinião sobre a refeição; sem resposta, sai o texto de reserva', async () => {
    const { answerFoodPhoto, inputs } = build({
      classify: { intent: 'GREETING' },
      failAnswers: true,
    });
    expect(await answerFoodPhoto('  ', ['arroz'])).toBe(msg.TECHNICAL_HOLD_MESSAGE);
    expect(inputs.at(-1)?.input.message).toMatch(/^O que você acha dessa refeição\?/);
  });
});
