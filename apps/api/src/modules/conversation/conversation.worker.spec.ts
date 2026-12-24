import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConversationWorker } from './conversation.worker';
import { ESCALATED_MESSAGE, FALLBACK_MESSAGE } from './messages';
import type { HandleInput, HandleResult } from './orchestrator.service';
import { TYPING_KEEP_ALIVE_MS } from './typing-keep-alive';

function setup(options: {
  result: HandleResult;
  quality?: 'legacy' | 'v2';
  turnId?: string | null;
  workMs?: number;
  late?: number;
  markFails?: boolean;
}) {
  const store = {
    persistTurn: vi.fn(async () => (options.turnId === undefined ? 't1' : options.turnId)),
    markGuarded: vi.fn(async () => {
      if (options.markFails) throw new Error('banco fora');
    }),
  };
  const lock = {
    acquire: vi.fn(async () => 'token'),
    extend: vi.fn(async () => undefined),
    release: vi.fn(async () => undefined),
  };
  const queues = { enqueue: vi.fn(async () => undefined) };
  const entry = JSON.stringify({ text: 'e o treino de hoje?', messageId: 'm1', ts: 2_000 });
  const older = JSON.stringify({ text: 'oi', messageId: 'm0', ts: 1_000 });
  const batch = {
    lrange: () => batch,
    del: () => batch,
    exec: async () => [[null, [entry, older]]],
  };
  const handle = vi.fn(async (_input: HandleInput) => {
    await new Promise((resolve) => setTimeout(resolve, options.workMs ?? 0));
    return options.result;
  });
  const logger = { setContext: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
  const worker = new ConversationWorker(
    { create: vi.fn() } as never,
    queues as never,
    lock as never,
    { hasActiveForUser: async () => true } as never,
    { isPaused: async () => false } as never,
    store as never,
    { handle } as never,
    { handle: async () => null } as never,
    { markResponded: async () => undefined } as never,
    {
      current: async () => ({
        ...DEFAULT_BEHAVIOR_FLAGS,
        conversationQuality: options.quality ?? 'v2',
      }),
    } as never,
    { multi: () => batch, llen: async () => options.late ?? 0 } as never,
    { forUser: () => 'batch' } as never,
    logger as never,
  );
  const fail = () =>
    (
      worker as unknown as { handleTerminalFailure(job: unknown, err: Error): Promise<void> }
    ).handleTerminalFailure({ data: { userId: 'u1', correlationId: 'c1' } }, new Error('caiu'));
  const process = () =>
    worker.process({ data: { userId: 'u1', correlationId: 'c1' }, attemptsMade: 0 } as never);
  return { process, fail, store, lock, queues, handle, logger };
}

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
    const { process, queues } = setup({
      result: { status: 'ANSWERED', reply: 'Pode sim' },
      late: 1,
    });
    await process();
    const followUp = (queues.enqueue.mock.calls as unknown[][]).find(
      ([, name]) => name === 'agent-response',
    )?.[2] as { correlationId: string };
    expect(followUp.correlationId).toEqual(expect.any(String));
    expect(followUp.correlationId).not.toBe('c1');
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

  it('aviso depois de esgotar as tentativas também conta como texto fixo', async () => {
    const { fail, queues } = setup({ result: { status: 'ANSWERED', reply: 'x' } });
    await fail();
    expect(queues.enqueue).toHaveBeenCalledWith(
      expect.any(String),
      'agent-message',
      expect.objectContaining({ text: FALLBACK_MESSAGE, sourceType: 'FIXED_FALLBACK' }),
      expect.anything(),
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
    );
  });
});
