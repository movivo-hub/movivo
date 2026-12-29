import { describe, expect, it, vi } from 'vitest';

import { conversations } from '../../core/database/schema';
import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { GUARDED_TURN } from '../student-state/conversation-window';
import { ConversationStore } from './conversation-store';

function setup(saved: { id: string }[]) {
  const values: Record<string, unknown>[] = [];
  const updates: Record<string, unknown>[] = [];
  const tx = {
    insert: () => ({
      values: (row: Record<string, unknown>) => {
        values.push(row);
        return { returning: async () => saved };
      },
    }),
    update: () => ({
      set: (row: Record<string, unknown>) => {
        updates.push(row);
        return { where: async () => undefined };
      },
    }),
  };
  const runAsUser = vi.fn(
    async (_userId: string, _role: string, work: (tx: unknown) => Promise<unknown>) => work(tx),
  );
  const events = { emitMessage: vi.fn() };
  const store = new ConversationStore(
    { runAsUser } as never,
    { encryptText: async (text: string) => `cifrado:${text}` } as never,
    events as never,
  );
  return { store, values, updates, events, runAsUser };
}

describe('conversa gravada', () => {
  it('devolve o id do turno do aluno, sem avisar o painel', async () => {
    const { store, values, events } = setup([{ id: 't1' }]);
    expect(await store.persistTurn({ userId: 'u1', direction: 'INBOUND', content: 'oi' })).toBe(
      't1',
    );
    expect(values[0]).toMatchObject({
      origin: 'STUDENT',
      hiddenInPanel: true,
      content: 'cifrado:oi',
      validationPassed: null,
    });
    expect(events.emitMessage).not.toHaveBeenCalled();
  });

  it('turno da MOVIVO avisa o painel; sem linha gravada, sem id', async () => {
    const { store, events } = setup([]);
    expect(
      await store.persistTurn({
        userId: 'u1',
        direction: 'OUTBOUND',
        content: 'Oi!',
        validationPassed: true,
        modelUsed: 'm',
      }),
    ).toBeNull();
    expect(events.emitMessage).toHaveBeenCalledWith('u1', 'OUTBOUND');
  });

  it('guarda a origem da resposta, e nada quando ela não vem', async () => {
    const { store, values } = setup([]);
    const reply = { userId: 'u1', direction: 'OUTBOUND', content: 'Oi' } as const;
    await store.persistTurn({ ...reply, sourceType: 'CHAT_REPLY' });
    await store.persistTurn(reply);
    expect(values.map((row) => row.sourceType)).toEqual(['CHAT_REPLY', null]);
  });

  it('marca o turno barrado no escopo do próprio aluno', async () => {
    const { store, updates, runAsUser } = setup([]);
    await store.markGuarded('u1', 't1');
    expect(updates).toEqual([{ sourceType: GUARDED_TURN }]);
    expect(runAsUser).toHaveBeenCalledWith('u1', 'USER', expect.any(Function));
  });

  it('as falas recentes chegam da mais antiga para a mais nova', async () => {
    const turn = (text: string, minute: number) => ({
      direction: 'OUTBOUND',
      content: text,
      at: new Date(Date.UTC(2026, 11, 20, 22, minute)),
    });
    const { db } = fakeTransaction([[conversations, [turn('b', 15), turn('a', 0)]]]);
    const store = new ConversationStore(
      db as never,
      { decryptText: async (text: string) => text } as never,
      {} as never,
    );
    const turns = await store.recentTurns('u1', new Date(0));
    expect(turns.map((t) => t.text)).toEqual(['a', 'b']);
  });
});
