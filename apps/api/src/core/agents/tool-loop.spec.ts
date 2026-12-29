import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { GatewayRequest, GatewayResult, TierRoute, ToolCall } from '../ai/ai.types';
import { defineAgentTool, type ToolContext } from './agent-tool';
import { ToolGate } from './tool-gate';
import { LENGTH_PATH, LOOP_DEFAULTS, ToolLoop, ToolLoopError, type LoopPolicy } from './tool-loop';

const context: ToolContext = {
  userId: 'u1',
  correlationId: 'corr',
  today: '2026-12-19',
  now: new Date('2026-12-19T12:00:00Z'),
  timezone: null,
  currentMessage: 'bebi 500 ml e quanto de proteína no pós?',
};

const order: string[] = [];
const water = defineAgentTool({
  name: 'registrar_agua',
  description: 'Registra água.',
  input: z.object({ trecho: z.string(), ml: z.number() }).strict(),
  effect: 'WRITE',
  perform: async (_context, input) => {
    order.push(`agua:${input.ml}`);
    return { status: 'DONE', facts: { ml: input.ml } };
  },
});
const evidence = defineAgentTool({
  name: 'buscar_evidencia',
  description: 'Busca evidência.',
  input: z.object({ perguntas: z.array(z.string()) }).strict(),
  effect: 'READ',
  perform: async () => {
    order.push('evidencia');
    return { status: 'DONE', facts: { trechos: 2 } };
  },
});

const routeA: TierRoute = {
  vendor: 'DEEPSEEK',
  model: 'deepseek-v4',
  maxOutputTokens: 1_000,
  timeoutMs: 30_000,
  temperature: 0,
  vision: false,
};
const routeB: TierRoute = { ...routeA, vendor: 'ANTHROPIC', model: 'claude-sonnet-5-5' };
const policy: LoopPolicy = {
  tier: 'STANDARD',
  routes: [routeA, routeB],
  reason: 'padrão',
  calls: LOOP_DEFAULTS.calls,
  deadlineMs: LOOP_DEFAULTS.deadlineMs,
};

const reply = (
  text: string,
  toolCalls?: ToolCall[],
  vendor: GatewayResult['vendor'] = 'DEEPSEEK',
  model = 'deepseek-v4',
): GatewayResult => ({
  text,
  vendor,
  model,
  usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
  latencyMs: 1,
  costBrl: 0.01,
  modelRunId: 'run',
  ...(toolCalls ? { toolCalls, reasoning: [{ kind: 'text', text: 'pensei' }] } : {}),
});

function scripted(...results: (GatewayResult | Error)[]) {
  const requests: GatewayRequest[] = [];
  const gateway = {
    complete: vi.fn(async (request: GatewayRequest) => {
      requests.push(structuredClone(request));
      const next = results[requests.length - 1] ?? results.at(-1);
      if (next instanceof Error) throw next;
      return next as GatewayResult;
    }),
  };
  return { gateway, requests };
}

const gateOf = (tools = [water, evidence]) =>
  new ToolGate(
    tools,
    context,
    { claim: async () => true, release: async () => undefined, spend: async () => true },
    { info: vi.fn() },
  );

const base = (gate: ToolGate) => ({
  taskId: 'conversation.agent',
  promptVersion: 'pv',
  userId: 'u1',
  system: 'sys',
  messages: [{ role: 'user' as const, content: context.currentMessage }],
  gate,
  policy,
});

describe('laço do agente com ferramentas', () => {
  it('o primeiro fornecedor não gasta o prazo do segundo', async () => {
    const { gateway, requests } = scripted(reply('Oi'));
    const slow = { ...routeA, timeoutMs: 60_000 };
    const last = { ...routeB, timeoutMs: 60_000 };
    await new ToolLoop(gateway, () => 0).run({
      ...base(gateOf()),
      policy: { ...policy, routes: [slow, last] },
    });
    expect(requests[0]?.routeOverrides?.map(({ timeoutMs }) => timeoutMs)).toEqual([
      LOOP_DEFAULTS.deadlineMs * 0.6,
      60_000,
    ]);
  });

  it('resposta cortada pede uma versão menor; cortada de novo, é reprovada', async () => {
    const cut = { ...reply('Comece pelo'), truncated: true };
    const fixed = scripted(cut, reply('Versão curta.'));
    expect(await new ToolLoop(fixed.gateway).run(base(gateOf()))).toMatchObject({
      text: 'Versão curta.',
      corrected: true,
      violations: [],
    });
    const still = scripted(cut, cut);
    expect((await new ToolLoop(still.gateway).run(base(gateOf()))).violations).toMatchObject([
      { path: LENGTH_PATH },
    ]);
  });

  it('resposta vazia não volta como fala vazia na correção', async () => {
    const { gateway, requests } = scripted(reply(' '), reply('Oi'));
    await new ToolLoop(gateway).run({
      ...base(gateOf()),
      review: async (text) => (text.trim() ? [] : [{ path: 'reply', message: 'vazia' }]),
    });
    expect(requests[1]?.messages.map(({ role }) => role)).toEqual(['user', 'user']);
  });

  it('lê em paralelo, escreve em ordem, devolve os resultados e fixa a rota usada', async () => {
    order.length = 0;
    const calls: ToolCall[] = [
      { id: 'w1', name: 'registrar_agua', arguments: '{"trecho":"bebi 500 ml","ml":500}' },
      { id: 'e1', name: 'buscar_evidencia', arguments: '{"perguntas":["proteína no pós"]}' },
      { id: 'w2', name: 'registrar_agua', arguments: '{"trecho":"bebi 500 ml","ml":501}' },
    ];
    const { gateway, requests } = scripted(
      reply('', calls),
      reply('Anotei os 500 ml. No pós, 20 a 40 g de proteína.'),
    );
    const outcome = await new ToolLoop(gateway).run(base(gateOf()));

    expect(outcome).toEqual({
      text: 'Anotei os 500 ml. No pós, 20 a 40 g de proteína.',
      steps: 2,
      violations: [],
      forcedFinal: false,
      corrected: false,
      costBrl: 0.02,
    });
    expect(order).toEqual(['evidencia', 'agua:500', 'agua:501']);
    const [first, second] = requests as [GatewayRequest, GatewayRequest];
    expect(first).toMatchObject({
      tier: 'STANDARD',
      json: false,
      toolChoice: 'auto',
      routeOverrides: [
        expect.objectContaining({ vendor: routeA.vendor, model: routeA.model }),
        routeB,
      ],
      trace: { step: 1, forcedFinal: false },
      routeReason: 'padrão',
    });
    expect(first.tools?.map((tool) => tool.name)).toEqual(['registrar_agua', 'buscar_evidencia']);
    expect(second.routeOverrides).toEqual([routeA]);
    expect(second.trace?.loopId).toBe(first.trace?.loopId);
    expect(second.tools).toEqual(first.tools);
    expect(second.deadline).toBeGreaterThanOrEqual(first.deadline as number);
    expect(second.messages.slice(1).map((message) => [message.role, message.toolCallId])).toEqual([
      ['assistant', undefined],
      ['tool', 'w1'],
      ['tool', 'e1'],
      ['tool', 'w2'],
    ]);
    expect(second.messages[1]).toMatchObject({
      toolCalls: calls,
      reasoning: [{ kind: 'text', text: 'pensei' }],
    });
  });

  it('o tempo gasto pela ferramenta não consome o prazo do modelo', async () => {
    let now = 0;
    const slow = defineAgentTool({
      ...water,
      perform: async () => {
        now += 90_000;
        return { status: 'DONE', facts: {} };
      },
    });
    const { gateway, requests } = scripted(
      reply('', [
        { id: 'w1', name: 'registrar_agua', arguments: '{"trecho":"bebi 500 ml","ml":500}' },
      ]),
      reply('Prontinho.'),
    );
    const outcome = await new ToolLoop(gateway, () => now).run(base(gateOf([slow])));
    expect(outcome).toMatchObject({ text: 'Prontinho.', forcedFinal: false });
    expect(requests[1]?.deadline).toBe((requests[0]?.deadline as number) + 90_000);
  });

  it('no limite de chamadas, a última vai sem ferramentas e chamadas pedidas são ignoradas', async () => {
    const { gateway, requests } = scripted(
      reply('Tudo certo.', [{ id: 'x', name: 'registrar_agua', arguments: '{}' }]),
    );
    const outcome = await new ToolLoop(gateway).run({
      ...base(gateOf()),
      policy: { ...policy, calls: 1 },
    });
    expect(outcome).toMatchObject({ text: 'Tudo certo.', steps: 1, forcedFinal: true });
    expect(requests[0]?.toolChoice).toBe('none');
    expect(requests[0]?.trace?.forcedFinal).toBe(true);
  });

  it('com pouco tempo restante, a chamada já vai para o texto final', async () => {
    const { gateway, requests } = scripted(reply('Respondo já.'));
    await new ToolLoop(gateway).run({
      ...base(gateOf()),
      policy: { ...policy, deadlineMs: LOOP_DEFAULTS.finalReserveMs - 1 },
    });
    expect(requests[0]?.toolChoice).toBe('none');
  });

  it('portão encerrado por negações força o texto no passo seguinte', async () => {
    const denied: ToolCall[] = [1, 2, 3].map((n) => ({
      id: `d${n}`,
      name: 'apagar',
      arguments: '{}',
    }));
    const { gateway, requests } = scripted(
      ...denied.map((each) => reply('', [each])),
      reply('Não consigo fazer isso.'),
    );
    const outcome = await new ToolLoop(gateway).run({
      ...base(gateOf()),
      policy: { ...policy, calls: 10 },
    });
    expect(requests.map((request) => request.toolChoice)).toEqual(['auto', 'auto', 'auto', 'none']);
    expect(outcome.forcedFinal).toBe(true);
  });

  it('chamada de ferramenta escrita como texto é falha, nunca resposta', async () => {
    const markup =
      '<｜｜DSML｜｜ calls>\n<｜｜DSML｜｜ invoke name="registrar_agua">\n</｜｜DSML｜｜ invoke>';
    await expect(
      new ToolLoop(scripted(reply(markup)).gateway).run(base(gateOf())),
    ).rejects.toMatchObject({
      writesAttempted: 0,
      cause: { message: 'o modelo escreveu a chamada de ferramenta como texto' },
    });
  });

  it('resposta reprovada ganha uma correção sem ferramentas, dentro do mesmo laço', async () => {
    const review = vi.fn(async (text: string) =>
      text.includes('registrei') ? [{ path: 'texto', message: 'afirmou ação sem ferramenta' }] : [],
    );
    const { gateway, requests } = scripted(
      reply('Pronto, registrei.'),
      reply('Me conta quanto você bebeu?'),
    );
    const outcome = await new ToolLoop(gateway).run({ ...base(gateOf()), review });
    expect(outcome).toEqual({
      text: 'Me conta quanto você bebeu?',
      steps: 2,
      violations: [],
      forcedFinal: true,
      corrected: true,
      costBrl: 0.02,
    });
    expect(requests[1]?.toolChoice).toBe('none');
    expect(requests.map((request) => request.correction)).toEqual([undefined, true]);
    expect(requests[1]?.messages.at(-1)).toEqual({
      role: 'user',
      content:
        'Essa resposta não pode ir para o aluno: afirmou ação sem ferramenta. Reescreva só a mensagem para o aluno, sem chamar ferramentas.',
    });
    expect(requests[1]?.messages.at(-2)).toEqual({
      role: 'assistant',
      content: 'Pronto, registrei.',
    });
  });

  it('a correção pensa pouco, mesmo quando a resposta pensou mais', async () => {
    const review = vi.fn(async (text: string) =>
      text === 'a' ? [{ path: 'texto', message: 'ruim' }] : [],
    );
    const { gateway, requests } = scripted(reply('a'), reply('b'));
    const request = base(gateOf());
    const routes = [{ ...routeA, reasoningEffort: 'medium' as const }];
    await new ToolLoop(gateway).run({ ...request, policy: { ...request.policy, routes }, review });
    expect(requests.map((r) => r.routeOverrides?.[0]?.reasoningEffort)).toEqual(['medium', 'low']);
  });

  it('correção que continua reprovada volta com as violações para o chamador', async () => {
    const review = vi.fn(async () => [{ path: 'texto', message: 'ruim' }]);
    const { gateway } = scripted(reply('a'), reply('b'));
    const outcome = await new ToolLoop(gateway).run({ ...base(gateOf()), review });
    expect(outcome.violations).toEqual([{ path: 'texto', message: 'ruim' }]);
  });

  it('falha do fornecedor vira erro do laço com as escritas já tentadas', async () => {
    const { gateway } = scripted(
      reply('', [
        { id: 'w', name: 'registrar_agua', arguments: '{"trecho":"bebi 500 ml","ml":500}' },
      ]),
      new Error('fora do ar'),
    );
    const failure = await new ToolLoop(gateway)
      .run(base(gateOf()))
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ToolLoopError);
    expect((failure as ToolLoopError).writesAttempted).toBe(1);
    expect((failure as ToolLoopError).cause).toEqual(new Error('fora do ar'));
  });

  it('resposta de rota fora da política mantém a lista da política', async () => {
    const { gateway, requests } = scripted(
      reply(
        '',
        [{ id: 'e', name: 'buscar_evidencia', arguments: '{"perguntas":["x"]}' }],
        'OPENAI',
        'gpt',
      ),
      reply('ok'),
    );
    await new ToolLoop(gateway).run(base(gateOf()));
    expect(requests[1]?.routeOverrides?.map(({ model }) => model)).toEqual([
      routeA.model,
      routeB.model,
    ]);
  });
});
