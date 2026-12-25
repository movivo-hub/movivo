import { describe, expect, it, vi } from 'vitest';

import type { ToolAgentRequest, ToolAgentResult } from '../../../core/agents/tool-agent-runner';
import type { Difficulty } from '../model-policy';
import type { RouteItem } from '../route-task';
import type { AnswerOutput } from '../tasks';
import type { AgentInput } from './agent-chat-task';
import { ACTION_PATH, SAFETY_PATH, TOPIC_PATH } from './agent-reply-review';
import { ConversationAgentService } from './conversation-agent.service';

type Request = ToolAgentRequest<AgentInput, AnswerOutput>;

const NOTHING_DONE = {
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
const question: RouteItem = {
  intent: 'TRAINING_QUESTION',
  text: 'e de costas?',
  question: 'Quantas séries de costas?',
};

function setup(options: {
  result?: Partial<ToolAgentResult<AnswerOutput>>;
  pending?: string[];
  flags?: string[];
  topic?: string;
}) {
  const requests: Request[] = [];
  const runner = {
    run: vi.fn(async (request: Request) => {
      requests.push(request);
      return {
        output: { reply: 'De 10 a 20 séries.', needsProfessional: false },
        violations: [],
        effects: NOTHING_DONE,
        error: null,
        ...options.result,
      };
    }),
  };
  const service = new ConversationAgentService(
    runner as never,
    { evaluate: async () => (options.flags ?? []).map((label) => ({ label })) } as never,
    { evaluate: async () => (options.topic ? { label: options.topic } : null) } as never,
    { describe: async () => options.pending ?? [] } as never,
  );
  const reply = (
    items: RouteItem[] = [question],
    signals: string[] = [],
    difficulty: Difficulty = 'low',
  ) =>
    service.reply({
      userId: 'u1',
      text: 'e de costas?',
      correlationId: 'c1',
      sources: {} as never,
      persona: 'PERSONA_FEMALE',
      today: '2026-12-21',
      now: new Date('2026-12-21T12:00:00Z'),
      timezone: null,
      items,
      signals,
      sensitive: signals.length > 0,
      difficulty,
      ports: {
        flow: vi.fn(),
        moveSession: vi.fn(),
        recordWeight: vi.fn(),
        recordWorkout: vi.fn(),
        shoppingList: vi.fn(),
        openCase: vi.fn(),
        evidence: vi.fn(),
      },
    });
  return { reply, requests };
}

describe('serviço do agente do chat', () => {
  it('entrega perguntas, sinais e pendências ao agente e devolve a resposta', async () => {
    const { reply, requests } = setup({ pending: ['Troca oferecida'] });
    expect(await reply([question], ['remédio'])).toMatchObject({
      kind: 'ANSWERED',
      topic: 'TRAINING',
      reply: 'De 10 a 20 séries.',
      needsProfessional: false,
    });
    expect(requests[0]?.input).toEqual({
      questions: ['Quantas séries de costas?'],
      signals: ['remédio'],
      pending: ['Troca oferecida'],
    });
    expect(requests[0]?.turn.currentMessage).toBe('e de costas?');
    expect(requests[0]?.tools.length).toBeGreaterThan(0);
  });

  it('sem pergunta, sinal nem pendência, a entrada vai vazia', async () => {
    const { reply, requests } = setup({});
    await reply([{ intent: 'WATER_LOG', text: 'bebi água' }]);
    expect(requests[0]?.input).toEqual({});
  });

  it.each<[RouteItem, Difficulty, string[], string, string]>([
    [{ intent: 'WATER_LOG', text: 'bebi água' }, 'none', [], 'FAST', 'registro:none'],
    [{ intent: 'WATER_LOG', text: 'bebi água' }, 'none', ['remédio'], 'STANDARD', 'cuidado:medium'],
    [question, 'low', [], 'STANDARD', 'tecnica:low'],
    [question, 'high', [], 'STANDARD', 'analise:high'],
  ])(
    'o modelo sai da dificuldade: %o com %s e sinais %o vai para %s',
    async (item, difficulty, signals, tier, reason) => {
      const { reply, requests } = setup({});
      await reply([item], signals, difficulty);
      expect(requests[0]).toMatchObject({ task: { tier }, reason });
    },
  );

  it('análise que cruza treino e alimentação sobe de nível', async () => {
    const { reply, requests } = setup({});
    const food: RouteItem = { intent: 'NUTRITION_QUESTION', text: 'e a dieta?' };
    await reply([question, food], [], 'high');
    expect(requests[0]).toMatchObject({ task: { tier: 'REASONING' }, reason: 'dificil:high' });
  });

  it('violação de segurança que sobra vira motivo de resposta segura', async () => {
    const { reply } = setup({
      result: {
        violations: [
          { path: SAFETY_PATH, message: 'indica remédio' },
          { path: ACTION_PATH, message: 'nada foi feito' },
        ],
      },
    });
    expect(await reply()).toMatchObject({ kind: 'UNSAFE', concerns: ['indica remédio'] });
  });

  it('o prazo segue a dificuldade, e o pedido de ação endurece a conferência', async () => {
    const { reply, requests } = setup({});
    await reply([question], [], 'high');
    await reply([{ intent: 'WATER_LOG', text: 'bebi água' }]);
    expect(requests.map(({ deadlineMs }) => deadlineMs)).toEqual([90_000, 40_000]);
    const paths = await Promise.all(
      requests.map(async ({ review }) =>
        (review as NonNullable<Request['review']>)(
          { reply: 'Seu almoço está registrado.', needsProfessional: false },
          NOTHING_DONE,
        ),
      ),
    );
    expect(paths.map((found) => found.length)).toEqual([0, 1]);
  });

  it('ação afirmada sem execução, erro ou resposta vazia contam como falha', async () => {
    const claimed = setup({ result: { violations: [{ path: ACTION_PATH, message: 'nada' }] } });
    expect(await claimed.reply()).toMatchObject({ kind: 'FAILED', error: expect.any(Error) });
    const error = new Error('fora');
    const broken = setup({ result: { output: null, error } });
    expect(await broken.reply()).toMatchObject({ kind: 'FAILED', error });
  });

  it('a conferência junta ação sem execução, regra dos profissionais e tema proibido', async () => {
    const { reply, requests } = setup({ flags: ['remédio'], topic: 'política' });
    await reply();
    const review = requests[0]?.review as NonNullable<Request['review']>;
    const found = await review(
      { reply: 'Registrei tudo.', needsProfessional: false },
      NOTHING_DONE,
    );
    expect(found.map((violation) => violation.path)).toEqual([
      ACTION_PATH,
      SAFETY_PATH,
      TOPIC_PATH,
    ]);
  });

  it('equipe citada passa quando a resposta encaminha ou a mensagem já vai para ela', async () => {
    const text = 'Vou passar isso para a equipe.';
    const plain = setup({});
    await plain.reply();
    const held = setup({});
    await held.reply([question], ['remédio']);
    const reviewOf = (requests: Request[], needsProfessional: boolean) =>
      (requests[0]?.review as NonNullable<Request['review']>)(
        { reply: text, needsProfessional },
        NOTHING_DONE,
      );
    expect(await reviewOf(plain.requests, false)).toMatchObject([{ path: ACTION_PATH }]);
    expect(await reviewOf(plain.requests, true)).toEqual([]);
    expect(await reviewOf(held.requests, false)).toEqual([]);
  });

  it('resposta limpa passa na conferência', async () => {
    const { reply, requests } = setup({});
    await reply();
    const review = requests[0]?.review as NonNullable<Request['review']>;
    expect(await review({ reply: 'Pode sim.', needsProfessional: false }, NOTHING_DONE)).toEqual(
      [],
    );
  });
});
