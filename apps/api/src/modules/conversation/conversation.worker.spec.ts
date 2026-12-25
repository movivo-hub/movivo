import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConversationWorker } from './conversation.worker';
import { ESCALATED_MESSAGE, FALLBACK_MESSAGE } from './messages';
import type { HandleInput, HandleResult } from './orchestrator.service';
import { TYPING_KEEP_ALIVE_MS } from './typing-keep-alive';

const BATCH = 'u1:ai-response:batch';
const ATTEMPTS = 5;

const said = (text: string, extra: object = {}) => JSON.stringify({ text, ...extra });

function fakeRedis(waiting: string[]) {
  const lists = new Map([[BATCH, waiting]]);
  const flags = new Set<string>();
  const at = (key: string) => lists.get(key) ?? [];
  const writes: Array<() => void> = [];
  const batch = {
    lset: (key: string, index: number, value: string) => {
      writes.push(() => at(key).splice(index, 1, value));
      return batch;
    },
    exec: async () => writes.splice(0).forEach((write) => write()),
  };
  return {
    multi: () => batch,
    lrange: async (key: string) => [...at(key)],
    ltrim: async (key: string, start: number) => void lists.set(key, at(key).slice(start)),
    llen: async (key: string) => at(key).length,
    set: async (key: string) => (flags.has(key) ? null : (flags.add(key), 'OK')),
    arrive: (line: string) => lists.set(BATCH, [...at(BATCH), line]),
    texts: () => at(BATCH).map((line) => (JSON.parse(line) as { text: string }).text),
  };
}

function setup(options: {
  result: HandleResult;
  quality?: 'legacy' | 'v2';
  turnId?: string | null;
  workMs?: number;
  late?: string;
  markFails?: boolean;
  waiting?: string[];
  consent?: boolean;
  paused?: boolean;
  privacyReply?: string;
  locked?: boolean;
}) {
  const redis = fakeRedis(
    options.waiting ?? [
      said('e o treino de hoje?', { messageId: 'm1', ts: 2_000 }),
      said('oi', { messageId: 'm0', ts: 1_000 }),
    ],
  );
  const store = {
    persistTurn: vi.fn(async (_turn: { direction: string; content: string }) =>
      options.turnId === undefined ? 't1' : options.turnId,
    ),
    markGuarded: vi.fn(async () => {
      if (options.markFails) throw new Error('banco fora');
    }),
  };
  const lock = {
    acquire: vi.fn(async () => (options.locked ? null : 'token')),
    extend: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  const queues = {
    enqueue: vi.fn(async (_queue: string, _name: string, _job: object, _options?: object) => 'id'),
  };
  const handle = vi.fn(async (_input: HandleInput) => {
    await new Promise((resolve) => setTimeout(resolve, options.workMs ?? 0));
    if (options.late) redis.arrive(options.late);
    return options.result;
  });
  const leftWithoutAnswer = vi.fn(async () => undefined);
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  let onFailed: (job: unknown, err: Error) => void = () => undefined;
  const worker = new ConversationWorker(
    {
      create: () => ({
        on: (_event: string, listener: typeof onFailed) => (onFailed = listener),
      }),
    } as never,
    queues as never,
    lock as never,
    { hasActiveForUser: async () => options.consent ?? true } as never,
    { isPaused: async () => options.paused ?? false } as never,
    store as never,
    { handle, leftWithoutAnswer } as never,
    { handle: async () => options.privacyReply ?? null } as never,
    { markResponded: async () => undefined } as never,
    {
      current: async () => ({
        ...DEFAULT_BEHAVIOR_FLAGS,
        conversationQuality: options.quality ?? 'v2',
      }),
    } as never,
    redis as never,
    { forUser: (...segments: string[]) => segments.join(':') } as never,
    logger as never,
  );
  worker.onModuleInit();
  const job = (attemptsMade: number) => ({
    id: 'job-1',
    data: { userId: 'u1', correlationId: 'c1' },
    attemptsMade,
    opts: { attempts: ATTEMPTS },
  });
  const failed = async (attemptsMade: number) => {
    onFailed(job(attemptsMade), new Error('caiu'));
    await new Promise((resolve) => setImmediate(resolve));
  };
  const process = () => worker.process(job(0) as never);
  const sent = () => queues.enqueue.mock.calls.filter(([, name]) => name === 'agent-message');
  const requeued = () => queues.enqueue.mock.calls.filter(([, name]) => name === 'agent-response');
  return {
    process,
    failed,
    lost: () => onFailed(undefined, new Error('sumiu')),
    store,
    lock,
    queues,
    handle,
    leftWithoutAnswer,
    logger,
    redis,
    sent,
    requeued,
  };
}

const ANSWERED: HandleResult = { status: 'ANSWERED', reply: 'Pode sim' };

describe('mensagem do aluno na fila', () => {
  afterEach(() => vi.useRealTimers());

  it('turno barrado é marcado na linha do aluno', async () => {
    const { process, store } = setup({
      result: { status: 'INFORMED', reply: 'Vamos focar no treino', guarded: true },
    });
    expect(await process()).toEqual({ status: 'INFORMED' });
    expect(store.markGuarded).toHaveBeenCalledWith('u1', 't1');
  });

  it('turno comum não é marcado, e sem id não há o que marcar', async () => {
    const plain = setup({ result: { status: 'ANSWERED', reply: 'Pode sim' }, quality: 'legacy' });
    await plain.process();
    expect(plain.store.markGuarded).not.toHaveBeenCalled();
    const unsaved = setup({
      result: { status: 'EMERGENCY', reply: 'Ligue 192', guarded: true },
      turnId: null,
    });
    await unsaved.process();
    expect(unsaved.store.markGuarded).not.toHaveBeenCalled();
  });

  it('turno barrado: a resposta sai antes da marca, e falha ao marcar não derruba a entrega', async () => {
    const { process, store, queues, logger } = setup({
      result: { status: 'EMERGENCY', reply: 'Ligue 192', guarded: true },
      markFails: true,
    });
    expect(await process()).toEqual({ status: 'EMERGENCY' });
    const sent = queues.enqueue.mock.invocationCallOrder[0] ?? Infinity;
    expect(sent).toBeLessThan(store.markGuarded.mock.invocationCallOrder[0] ?? 0);
    expect(logger.warn).toHaveBeenCalledWith(
      expect.objectContaining({ event: 'guarded_turn_not_marked' }),
      expect.any(String),
    );
  });

  it('a hora de chegada é a da mensagem mais antiga do lote', async () => {
    const { process, handle } = setup({ result: { status: 'ANSWERED', reply: 'Pode sim' } });
    await process();
    expect(handle).toHaveBeenCalledWith(expect.objectContaining({ receivedAt: 1_000 }));
  });

  it('mensagem que chegou durante a resposta volta à fila com identidade própria', async () => {
    const { process, requeued, redis } = setup({ result: ANSWERED, late: said('e a dieta?') });
    await process();
    const followUp = requeued()[0]?.[2] as { correlationId: string };
    expect(followUp.correlationId).toEqual(expect.any(String));
    expect(followUp.correlationId).not.toBe('c1');
    expect(redis.texts()).toEqual(['e a dieta?']);
  });

  it('respondida, a mensagem sai da fila', async () => {
    const { process, redis, requeued } = setup({ result: ANSWERED });
    await process();
    expect(redis.texts()).toEqual([]);
    expect(requeued()).toEqual([]);
  });

  it('falhou no meio: a mensagem espera a próxima tentativa e entra uma vez só no histórico', async () => {
    const { process, handle, redis, store, requeued, sent } = setup({ result: ANSWERED });
    handle.mockRejectedValueOnce(new Error('banco fora'));
    await expect(process()).rejects.toThrow('banco fora');
    expect(redis.texts()).toEqual(['e o treino de hoje?', 'oi']);
    expect(requeued()).toEqual([]);

    redis.arrive(said('e amanhã?', { messageId: 'm2', ts: 3_000 }));
    await process();
    expect(handle).toHaveBeenLastCalledWith(
      expect.objectContaining({
        text: 'e o treino de hoje? oi e amanhã?',
        messageIds: ['m1', 'm0', 'm2'],
      }),
    );
    const inbound = store.persistTurn.mock.calls.filter(([turn]) => turn.direction === 'INBOUND');
    expect(inbound.map(([turn]) => turn.content)).toEqual(['e o treino de hoje? oi', 'e amanhã?']);
    expect(sent()).toHaveLength(1);
    expect(redis.texts()).toEqual([]);
  });

  it('turno barrado que só passou na segunda tentativa ainda é marcado', async () => {
    const { process, handle, store } = setup({
      result: { status: 'INFORMED', reply: 'Vamos focar no treino', guarded: true },
    });
    handle.mockRejectedValueOnce(new Error('banco fora'));
    await expect(process()).rejects.toThrow();
    await process();
    expect(store.markGuarded).toHaveBeenCalledWith('u1', 't1');
  });

  it('outra resposta em andamento: a mensagem volta à fila em vez de sumir', async () => {
    const busy = setup({ result: ANSWERED, locked: true });
    expect(await busy.process()).toEqual({ status: 'LOCKED' });
    expect(busy.requeued()).toHaveLength(1);
    expect(busy.redis.texts()).toHaveLength(2);
    const nothing = setup({ result: ANSWERED, locked: true, waiting: [] });
    await nothing.process();
    expect(nothing.requeued()).toEqual([]);
  });

  it('fila já respondida ou linha ilegível não gera mensagem nenhuma', async () => {
    const { process, queues, redis } = setup({ result: ANSWERED, waiting: ['{', said('')] });
    expect(await process()).toEqual({ status: 'EMPTY' });
    expect(queues.enqueue).not.toHaveBeenCalled();
    expect(redis.texts).not.toThrow();
  });

  it('sem consentimento descarta; pausada e só agradecimento guardam sem responder', async () => {
    const revoked = setup({ result: ANSWERED, consent: false });
    expect(await revoked.process()).toEqual({ status: 'CONSENT_REVOKED' });
    expect(revoked.store.persistTurn).not.toHaveBeenCalled();
    expect(revoked.redis.texts()).toEqual([]);

    const paused = setup({ result: ANSWERED, paused: true });
    expect(await paused.process()).toEqual({ status: 'PAUSED' });
    const thanks = setup({ result: ANSWERED, waiting: [said('valeu'), said('ok')] });
    expect(await thanks.process()).toEqual({ status: 'ACK_SILENT' });
    for (const { store, handle, sent } of [paused, thanks]) {
      expect(store.persistTurn).toHaveBeenCalledOnce();
      expect(handle).not.toHaveBeenCalled();
      expect(sent()).toEqual([]);
    }
  });

  it('pedido sobre as fotos é respondido sem passar pelo atendimento', async () => {
    const { process, handle, sent } = setup({ result: ANSWERED, privacyReply: 'Apaguei as fotos' });
    expect(await process()).toEqual({ status: 'PHOTO_CONSENT_FLOW' });
    expect(handle).not.toHaveBeenCalled();
    expect(sent()[0]?.[2]).toMatchObject({ text: 'Apaguei as fotos', recorded: true });
  });

  it('histórico fora do ar não segura a resposta: quem envia grava', async () => {
    const { process, store, sent } = setup({ result: ANSWERED });
    store.persistTurn.mockImplementation(async ({ direction }) => {
      if (direction === 'OUTBOUND') throw new Error('banco fora');
      return 't1';
    });
    expect(await process()).toEqual({ status: 'ANSWERED' });
    expect(sent()[0]?.[2]).toMatchObject({
      text: 'Pode sim',
      recorded: false,
      sourceType: 'CHAT_REPLY',
    });
  });

  it('a origem dita pelo atendimento vale mais que o texto', async () => {
    const { process, store } = setup({
      result: { status: 'ESCALATED', reply: 'Anotei. Já volto.', source: 'FIXED_TECHNICAL' },
    });
    await process();
    expect(store.persistTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceType: 'FIXED_TECHNICAL' }),
    );
  });

  it('texto fixo e resposta escrita saem com origens diferentes no histórico', async () => {
    const written = setup({ result: { status: 'ANSWERED', reply: 'Pode sim' } });
    await written.process();
    expect(written.store.persistTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({ direction: 'OUTBOUND', sourceType: 'CHAT_REPLY' }),
    );
    const fixed = setup({ result: { status: 'ESCALATED', reply: ESCALATED_MESSAGE } });
    await fixed.process();
    expect(fixed.store.persistTurn).toHaveBeenLastCalledWith(
      expect.objectContaining({ direction: 'OUTBOUND', sourceType: 'FIXED_ESCALATED' }),
    );
  });

  it('na segunda falha o aluno é avisado que a resposta vem, uma vez só', async () => {
    const { failed, sent } = setup({ result: ANSWERED });
    await failed(1);
    expect(sent()).toEqual([]);
    await failed(2);
    await failed(2);
    expect(sent()).toHaveLength(1);
    expect(sent()[0]?.[2]).toMatchObject({ text: FALLBACK_MESSAGE, sourceType: 'FIXED_FALLBACK' });
  });

  it('esgotadas as tentativas vira caso da equipe, e a mensagem nova segue na fila', async () => {
    const { process, handle, failed, leftWithoutAnswer, redis } = setup({ result: ANSWERED });
    handle.mockRejectedValue(new Error('banco fora'));
    await expect(process()).rejects.toThrow();
    redis.arrive(said('e a dieta?'));
    await failed(ATTEMPTS);
    expect(leftWithoutAnswer).toHaveBeenCalledWith('u1');
    expect(redis.texts()).toEqual(['e a dieta?']);
  });

  it('sem mensagem tentada, ou com outra resposta em andamento, não abre caso', async () => {
    const untouched = setup({ result: ANSWERED });
    await untouched.failed(ATTEMPTS);
    const busy = setup({ result: ANSWERED, locked: true });
    await busy.failed(ATTEMPTS);
    for (const { leftWithoutAnswer, redis } of [untouched, busy]) {
      expect(leftWithoutAnswer).not.toHaveBeenCalled();
      expect(redis.texts()).toHaveLength(2);
    }
  });

  it('se nem o aviso sai, a falha fica registrada', async () => {
    const { failed, lost, queues, logger } = setup({ result: ANSWERED });
    lost();
    queues.enqueue.mockRejectedValue(new Error('redis fora'));
    await failed(2);
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ jobId: 'job-1' }),
      expect.any(String),
    );
  });

  it('resposta demorada renova a trava do aluno e o "digitando"', async () => {
    vi.useFakeTimers();
    const { process, lock, queues } = setup({
      result: { status: 'ANSWERED', reply: 'Pode sim' },
      workMs: TYPING_KEEP_ALIVE_MS * 2 + 1,
    });
    const running = process();
    await vi.advanceTimersByTimeAsync(TYPING_KEEP_ALIVE_MS * 2 + 1);
    await running;
    expect(lock.extend).toHaveBeenCalledTimes(2);
    expect(lock.extend).toHaveBeenCalledWith('u1', 'token');
    expect(queues.enqueue).toHaveBeenCalledWith(
      expect.any(String),
      'agent-typing',
      expect.objectContaining({ typingMs: TYPING_KEEP_ALIVE_MS }),
      { attempts: 1 },
    );
  });
});
