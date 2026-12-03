import { describe, expect, it, vi } from 'vitest';

import { TierUnavailableError, VendorError } from '../../core/ai/ai.types';
import { IdeaAssistantService } from './idea-assistant.service';

vi.mock('./marketing-context', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./marketing-context')>()),
  loadMarketingSnapshot: vi.fn(async () => ({
    networks: [],
    metrics: [],
    upcoming: [],
    ideas: [],
    pillarsLast60Days: {},
  })),
}));

const CHAT = '33333333-3333-4333-8333-333333333333';
const ACTOR = { userId: '11111111-1111-4111-8111-111111111111', role: 'MARKETING', jti: 'j' };

function chain(rows: unknown[]) {
  const value: Record<string, unknown> = {};
  for (const name of ['from', 'where', 'innerJoin', 'leftJoin', 'orderBy'])
    value[name] = () => value;
  value.limit = () => Promise.resolve(rows);
  value.then = (resolve: (v: unknown[]) => unknown) => Promise.resolve(rows).then(resolve);
  return value;
}

const chatRow = (over: object = {}) => ({
  id: CHAT,
  title: 'Nova conversa',
  channel: 'PANEL',
  clientName: null,
  grantId: null,
  createdBy: ACTOR.userId,
  archivedAt: null,
  lastMessageAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...over,
});

function setup(gatewayResult: unknown, chat = chatRow()) {
  const inserted: Record<string, unknown>[] = [];
  const selects: unknown[][] = [[chat], [], [{ chat, createdByName: 'Rodrigo' }], [], []];
  const tx = {
    select: vi.fn(() => chain(selects.shift() ?? [])),
    insert: vi.fn(() => ({
      values: (values: Record<string, unknown>) => {
        inserted.push(values);
        return Object.assign(Promise.resolve(), { returning: async () => [{ id: CHAT }] });
      },
    })),
    update: vi.fn(() => ({ set: () => ({ where: () => Promise.resolve() }) })),
    delete: vi.fn(() => ({ where: () => Promise.resolve() })),
  };
  const db = { runAsSystem: vi.fn((cb: (t: unknown) => unknown) => cb(tx)) };
  const gateway = {
    complete: vi.fn(async () => {
      if (gatewayResult instanceof Error) throw gatewayResult;
      return { text: gatewayResult, model: 'gemini-3.8-flash' };
    }),
  };
  const config = {
    llm: {
      geminiApiKey: 'AIza-x',
      geminiModel: 'gemini-3.8-flash',
      geminiFallbackModel: 'gemini-3.5-flash-lite',
    },
  };
  const service = new IdeaAssistantService(
    db as never,
    { append: vi.fn() } as never,
    gateway as never,
    config as never,
    { createPost: vi.fn() } as never,
  );
  return { service, inserted, gateway };
}

describe('assistente de ideias (painel)', () => {
  it('pergunta ao Gemini com a rota dedicada, sem dado de saúde, e guarda as ideias da resposta', async () => {
    const { service, inserted, gateway } = setup(
      JSON.stringify({
        reply: 'Seguem ideias — boas para dezembro',
        ideas: [
          {
            title: 'Treino de 20 min',
            angle: 'Para quem viaja',
            format: 'VIDEO_CURTO',
            pillar: 'EDUCACAO',
          },
        ],
      }),
    );
    await service.send(CHAT, { content: 'Ideias para dezembro?' });
    expect(gateway.complete).toHaveBeenCalledWith(
      expect.objectContaining({
        dataClass: 'NON_HEALTH',
        taskId: 'marketing.idea_chat',
        routeOverrides: [
          expect.objectContaining({ model: 'gemini-3.8-flash' }),
          expect.objectContaining({ model: 'gemini-3.5-flash-lite' }),
        ],
      }),
    );
    const answer = inserted.find((row) => row.role === 'ASSISTANT');
    expect(answer).toMatchObject({ failed: false, model: 'gemini-3.8-flash' });
    expect(answer?.content).not.toContain('—');
    expect(answer?.ideas).toEqual([
      {
        title: 'Treino de 20 min',
        angle: 'Para quem viaja',
        format: 'VIDEO_CURTO',
        pillar: 'EDUCACAO',
        savedPostId: null,
      },
    ]);
  });

  it('cota gratuita esgotada vira resposta marcada como falha, com o motivo', async () => {
    const quota = new TierUnavailableError('STANDARD', 'x', {
      cause: new VendorError('AUTH', 'GEMINI', '429 saldo ou cota do fornecedor'),
    });
    const { service, inserted } = setup(quota);
    await service.send(CHAT, { content: 'Oi' });
    const answer = inserted.find((row) => row.role === 'ASSISTANT');
    expect(answer).toMatchObject({ failed: true });
    expect(answer?.content).toMatch(/cota gratuita do Gemini/);
  });

  it('conversa do conector e conversa arquivada não recebem mensagem pelo painel', async () => {
    await expect(
      setup('{}', chatRow({ channel: 'CONNECTOR' })).service.send(CHAT, { content: 'Oi' }),
    ).rejects.toThrow(/Claude ou no ChatGPT/);
    await expect(
      setup('{}', chatRow({ archivedAt: new Date() })).service.send(CHAT, { content: 'Oi' }),
    ).rejects.toThrow(/Desarquive/);
  });
});

describe('Gemini sobrecarregado', () => {
  it('erro 5xx do Google vira aviso de sobrecarga, não erro genérico', async () => {
    const overloaded = new TierUnavailableError('STANDARD', 'x', {
      cause: new VendorError('SERVER', 'GEMINI', '503 erro do servidor'),
    });
    const { service, inserted } = setup(overloaded);
    await service.send(CHAT, { content: 'Oi' });
    expect(inserted.find((row) => row.role === 'ASSISTANT')?.content).toMatch(/sobrecarregados/);
  });
});
