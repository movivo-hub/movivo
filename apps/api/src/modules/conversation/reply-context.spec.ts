import { describe, expect, it, vi } from 'vitest';

import { withReplyTo } from './reply-context';

function sources(conversation: unknown) {
  return {
    methodology: vi.fn().mockResolvedValue({ text: 'metodologia' }),
    state: vi
      .fn()
      .mockResolvedValue({ slices: { conversation, memory: { notes: [] } }, version: 3 }),
  };
}

describe('withReplyTo', () => {
  it('sem mensagem citada devolve as mesmas fontes', () => {
    const base = sources({ turns: [] });
    expect(withReplyTo(base as never, undefined)).toBe(base);
    expect(withReplyTo(base as never, '')).toBe(base);
  });

  it('a mensagem citada entra na conversa que os agentes leem', async () => {
    const base = sources({ turns: [{ from: 'student', text: 'De noite' }] });
    const decorated = withReplyTo(base as never, 'Qual horário fica melhor?');
    const state = await decorated.state(['conversation', 'memory']);
    expect(state).toEqual({
      slices: {
        conversation: {
          turns: [{ from: 'student', text: 'De noite' }],
          replyingTo: 'Qual horário fica melhor?',
        },
        memory: { notes: [] },
      },
      version: 3,
    });
    expect(await decorated.methodology(['COMMUNICATION'])).toEqual({ text: 'metodologia' });
    expect(base.methodology).toHaveBeenCalledWith(['COMMUNICATION']);
  });

  it('na conversa em turnos, a mensagem citada entra na janela', async () => {
    const window = { turns: [], summary: null };
    const base = {
      methodology: vi.fn(),
      state: vi.fn().mockResolvedValue({ slices: { conversationWindow: window }, version: 1 }),
    };
    const state = await withReplyTo(base as never, 'Posso mover?').state(['conversationWindow']);
    expect(state.slices).toEqual({ conversationWindow: { ...window, replyingTo: 'Posso mover?' } });
  });

  it('tarefa que não lê a conversa recebe o estado sem mudança', async () => {
    const base = sources(undefined);
    const state = await withReplyTo(base as never, 'Posso mover?').state(['memory']);
    expect(state.slices).toEqual({ conversation: undefined, memory: { notes: [] } });
  });
});
