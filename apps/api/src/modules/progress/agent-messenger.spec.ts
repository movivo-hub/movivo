import { describe, expect, it, vi } from 'vitest';

import { AgentMessenger, textOf } from './agent-messenger';

const ANA = '11111111-1111-4111-8111-111111111111';
const BRUNO = '22222222-2222-4222-8222-222222222222';

const NOW = new Date('2026-12-13T22:15:00Z');

function makeMessenger(options: { sends?: number[]; turns?: object[]; contact?: object } = {}) {
  const store = {
    persistTurn: vi.fn().mockResolvedValue(undefined),
    recentTurns: vi.fn().mockResolvedValue(options.turns ?? []),
  };
  const queues = { enqueue: vi.fn().mockResolvedValue(undefined) };
  const sent = new Map<string, number>((options.sends ?? []).map((at) => [`${at}:x`, at]));
  const redis = {
    zrangebyscore: vi.fn(async (_key: string, min: number) =>
      [...sent.entries()].filter(([, at]) => at >= min).flatMap(([m, at]) => [m, String(at)]),
    ),
    zadd: vi.fn(async (_key: string, at: number, member: string) => sent.set(member, at)),
    zremrangebyscore: vi.fn().mockResolvedValue(0),
    expire: vi.fn().mockResolvedValue(1),
  };
  const keys = { forUser: (user: string, ...parts: string[]) => [user, ...parts].join(':') };
  const logger = { setContext: vi.fn(), warn: vi.fn(), info: vi.fn() };
  const messenger = new AgentMessenger(
    store as never,
    queues as never,
    {
      of: vi.fn().mockResolvedValue({ nutrition: true, fewerMessages: false, ...options.contact }),
    } as never,
    redis as never,
    keys as never,
    logger as never,
  );
  return { messenger, queues, store, redis };
}

const minutesAgo = (minutes: number) => NOW.getTime() - minutes * 60_000;

const outboundJobIds = (queues: { enqueue: ReturnType<typeof vi.fn> }) =>
  queues.enqueue.mock.calls
    .filter((call) => call[0] === 'whatsapp-outbound')
    .map((call) => (call[3] as { jobId: string }).jobId);

describe('AgentMessenger', () => {
  it('o mesmo fato do dia para dois alunos gera dois jobs distintos (nenhum é descartado como duplicado)', async () => {
    const { messenger, queues } = makeMessenger();
    const dedupeId = 'silence_2026-11-11_LUNCH';

    await messenger.send(ANA, ['almoço da Ana'], dedupeId);
    await messenger.send(BRUNO, ['almoço do Bruno'], dedupeId);

    const [ana, bruno] = outboundJobIds(queues);
    expect(ana).toBe(`agent-message_${ANA}_${dedupeId}`);
    expect(bruno).toBe(`agent-message_${BRUNO}_${dedupeId}`);
    expect(ana).not.toBe(bruno);
  });

  it('o mesmo fato para o mesmo aluno continua idempotente', async () => {
    const { messenger, queues } = makeMessenger();
    await messenger.send(ANA, ['a'], 'day-summary_2026-11-11');
    await messenger.send(ANA, ['a'], 'day-summary_2026-11-11');
    const [first, second] = outboundJobIds(queues);
    expect(first).toBe(second);
  });

  it('o quarto acompanhamento em 3 horas espera a janela abrir, sem gravar nada agora', async () => {
    const { messenger, queues, store } = makeMessenger({
      sends: [minutesAgo(170), minutesAgo(60), minutesAgo(10)],
    });
    await messenger.send(ANA, ['Boa noite!'], 'nutrition_u_2026-12-13', NOW);
    expect(store.persistTurn).not.toHaveBeenCalled();
    expect(queues.enqueue).toHaveBeenCalledWith(
      'student-follow-up',
      'deferred-message',
      {
        kind: 'DEFERRED_MESSAGE',
        userId: ANA,
        messages: ['Boa noite!'],
        dedupeId: 'nutrition_u_2026-12-13',
      },
      {
        jobId: `deferred_${ANA}_nutrition_u_2026-12-13_${NOW.getTime() + 11 * 60_000}`,
        delay: 11 * 60_000,
      },
    );
  });

  it('com pergunta nossa sem resposta, o acompanhamento vai sem perguntar de novo', async () => {
    const turns = [
      { direction: 'OUTBOUND', text: 'Qual horário fica melhor?', at: new Date(minutesAgo(15)) },
    ];
    const { messenger, store, redis } = makeMessenger({ turns });
    await messenger.send(
      ANA,
      ['Bom começo!', 'Você conseguiu treinar?'],
      'training_u_2026-12-13',
      NOW,
    );
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Bom começo!' }),
    );
    expect(redis.zadd).toHaveBeenCalledWith(
      `${ANA}:proactive:sent`,
      NOW.getTime(),
      `${NOW.getTime()}:training_u_2026-12-13`,
    );
    expect(store.recentTurns).toHaveBeenCalledWith(ANA, new Date(NOW.getTime() - 6 * 3_600_000));
  });

  it('se a mensagem só repetiria a pergunta, não manda', async () => {
    const turns = [
      { direction: 'OUTBOUND', text: 'Como foi o treino?', at: new Date(minutesAgo(5)) },
    ];
    const { messenger, store, queues } = makeMessenger({ turns });
    await messenger.send(ANA, ['O que atrapalhou?'], 'silence_1_2026-12-13', NOW);
    expect(store.persistTurn).not.toHaveBeenCalled();
    expect(queues.enqueue).not.toHaveBeenCalled();
  });

  it('a frase que o treinador acabou de dizer não volta na mensagem da nutricionista', async () => {
    const said = 'Você treinou quatro vezes e registrou quase todas as refeições da semana.';
    const turns = [
      { direction: 'OUTBOUND', text: said, at: new Date(minutesAgo(15)) },
      {
        direction: 'INBOUND',
        text: 'A fibra ficou abaixo da meta nos dias completos, né',
        at: new Date(minutesAgo(5)),
      },
    ];
    const { messenger, store } = makeMessenger({ turns });
    await messenger.send(
      ANA,
      [`${said} A fibra ficou abaixo da meta nos dias completos, né.`],
      'nutrition_u_2026-12-13',
      NOW,
    );
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'A fibra ficou abaixo da meta nos dias completos, né.' }),
    );
  });

  it('resposta ao que o aluno fez (dor, treino registrado) não entra no limite', async () => {
    const { messenger, store, redis } = makeMessenger({
      sends: [minutesAgo(30), minutesAgo(20), minutesAgo(10)],
    });
    await messenger.send(ANA, ['Como está a dor agora?'], 'pain_exec-1', NOW);
    expect(redis.zrangebyscore).not.toHaveBeenCalled();
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Como está a dor agora?' }),
    );
  });

  it('texto fixo escrito no código sai sem ir para a auditoria de qualidade', async () => {
    const { messenger, queues } = makeMessenger();
    await messenger.sendFixedText(ANA, ['Bom dia!'], 'cycle_reassessment_c1', NOW);
    const names = queues.enqueue.mock.calls.map((call) => call[1]);
    expect(names).toEqual(['agent-message']);
  });

  it('mensagem do agente sai e vai para a auditoria de qualidade', async () => {
    const { messenger, queues } = makeMessenger();
    await messenger.send(ANA, ['Bom dia!'], 'cycle_reassessment_c1', NOW);
    const names = queues.enqueue.mock.calls.map((call) => call[1]);
    expect(names).toEqual(['agent-message', 'quality-review']);
  });

  it('quem pediu menos mensagens recebe uma só, com tudo o que ela precisa dizer', async () => {
    const { messenger, store } = makeMessenger({ contact: { fewerMessages: true } });
    await messenger.send(ANA, ['Bom treino hoje!', 'Na próxima, suba 2 kg.'], 'workout_e1', NOW);
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Bom treino hoje!\n\nNa próxima, suba 2 kg.' }),
    );
  });

  it('o que não cabe numa mensagem só continua separado', () => {
    const long = 'a'.repeat(3_000);
    expect(textOf([long, long], true)).toBe(textOf([long, long], false));
    expect(textOf(['a', 'b'], false)).not.toBe(textOf(['a', 'b'], true));
  });

  it('quem deixou a alimentação de fora não recebe pergunta sobre comida', async () => {
    const { messenger, store, queues } = makeMessenger({ contact: { nutrition: false } });
    await messenger.send(ANA, ['O que você almoçou hoje?'], 'daily_1', NOW);
    expect(queues.enqueue).not.toHaveBeenCalled();
    await messenger.send(
      ANA,
      ['Seu treino está em dia. Como foi o jantar? E o joelho, melhorou?'],
      'daily_2',
      NOW,
    );
    expect(store.persistTurn).toHaveBeenCalledWith(
      expect.objectContaining({ content: 'Seu treino está em dia. E o joelho, melhorou?' }),
    );
  });

  it('texto fixo adiado pelo limite guarda que não passa pela auditoria', async () => {
    const { messenger, queues } = makeMessenger({
      sends: [minutesAgo(170), minutesAgo(60), minutesAgo(10)],
    });
    await messenger.sendFixedText(ANA, ['Boa noite!'], 'silence_2026-12-13_1900', NOW);
    expect(queues.enqueue).toHaveBeenCalledWith(
      'student-follow-up',
      'deferred-message',
      expect.objectContaining({ kind: 'DEFERRED_MESSAGE', fixedText: true }),
      expect.anything(),
    );
  });
});
