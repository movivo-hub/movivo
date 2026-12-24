import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { GatewayRequest, GatewayResult, TierRoute, ToolCall } from '../ai/ai.types';
import { defineAgentTask, type Violation } from './agent-task';
import { defineAgentTool } from './agent-tool';
import { AGENT_TURNS_PER_DAY, ToolAgentRunner, type ToolAgentRequest } from './tool-agent-runner';

type Reply = { reply: string };

const task = defineAgentTask<{ note?: string }, Reply>({
  id: 'teste.agente',
  role: 'Quem acompanha.',
  instructions: 'Responda.',
  tier: 'STANDARD',
  methodology: [],
  state: ['goals', 'conversation'],
  input: z.object({ note: z.string().optional() }),
  output: z.object({ reply: z.string().min(1) }),
  validators: [
    (_input, output) =>
      output.reply.includes('longa')
        ? [{ path: 'reply', message: 'longa demais', severity: 'ADVISORY' }]
        : [],
  ],
  textOutput: { format: 'texto', decode: (text) => ({ reply: text }) },
  reasoningEffort: 'low',
  maxCorrectionRounds: 1,
});

const route: TierRoute = {
  vendor: 'DEEPSEEK',
  model: 'm',
  maxOutputTokens: 1_000,
  timeoutMs: 1_000,
  temperature: 0,
  vision: false,
};

const water = defineAgentTool({
  name: 'registrar_agua',
  description: 'Registra água.',
  input: z.object({ trecho: z.string(), ml: z.number() }).strict(),
  effect: 'WRITE',
  perform: async (_context, { ml }) => ({
    status: 'DONE',
    facts: { ml },
    confirmation: `${ml} ml anotados`,
  }),
});

const waterCall: ToolCall = {
  id: 'c1',
  name: 'registrar_agua',
  arguments: '{"trecho":"bebi 500 ml","ml":500}',
};

function setup(...answers: (string | ToolCall[] | Error)[]) {
  const requests: GatewayRequest[] = [];
  const gateway = {
    routesFor: vi.fn(async () => [route]),
    complete: vi.fn(async (request: GatewayRequest): Promise<GatewayResult> => {
      requests.push(structuredClone(request));
      const next = answers[requests.length - 1];
      if (next instanceof Error) throw next;
      return {
        text: typeof next === 'string' ? next : '',
        ...(Array.isArray(next) ? { toolCalls: next } : {}),
        vendor: 'DEEPSEEK',
        model: 'm',
        usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
        latencyMs: 1,
        costBrl: 0.01,
        modelRunId: 'run',
      };
    }),
  };
  const profiles = {
    forTask: vi.fn(async () => null),
    persona: vi.fn(async () => ({ agent: 'PERSONA_FEMALE', version: 2, content: 'Mariana' })),
  };
  const spend = vi.fn(async () => true);
  const ledger = { forStudent: vi.fn(() => ({ claim: async () => true, spend })) };
  const logger = { setContext: vi.fn(), info: vi.fn() };
  const runner = new ToolAgentRunner(
    gateway as never,
    profiles as never,
    ledger as never,
    logger as never,
  );
  const run = (extra: Partial<ToolAgentRequest<{ note?: string }, Reply>> = {}) =>
    runner.run({
      task,
      input: {},
      sources: {
        methodology: async () => ({ text: '', versions: {} }),
        state: async () => ({ slices: { goals: {} }, version: 1 }),
      },
      persona: 'PERSONA_FEMALE',
      turn: {
        userId: 'u1',
        correlationId: 'corr',
        today: '2026-12-21',
        now: new Date('2026-12-21T12:00:00Z'),
        timezone: null,
        currentMessage: 'bebi 500 ml',
      },
      tools: [water],
      reason: 'padrao',
      ...extra,
    });
  return { run, requests, logger, ledger, spend };
}

describe('executor do agente com ferramentas', () => {
  it('chama a ferramenta, devolve a resposta e o que foi feito', async () => {
    const { run, requests, ledger } = setup([waterCall], 'Anotei os 500 ml.');
    const result = await run();
    expect(result).toMatchObject({
      output: { reply: 'Anotei os 500 ml.' },
      violations: [],
      error: null,
      effects: {
        writesAttempted: 1,
        writesCompleted: 1,
        literals: [],
        confirmations: ['500 ml anotados'],
      },
    });
    expect(ledger.forStudent).toHaveBeenCalledWith('u1');
    expect(requests[0]).toMatchObject({
      taskId: 'teste.agente',
      json: false,
      routeOverrides: [{ model: 'm', reasoningEffort: 'low' }],
      routeReason: 'padrao',
    });
    expect(requests[0]?.system).toContain('Mariana');
    expect(requests[0]?.promptVersion).toMatch(/PERSONA_FEMALE\.v2\.tools-[0-9a-f]{12}$/);
  });

  it('passou do limite de conversas do dia: não chama o modelo e devolve a falha', async () => {
    const { run, requests, spend } = setup('Oi');
    spend.mockResolvedValue(false);
    const result = await run();
    expect(requests).toHaveLength(0);
    expect(result).toMatchObject({ output: null, effects: { writesAttempted: 0 } });
    expect(result.error).toBeInstanceOf(Error);
    expect(spend).toHaveBeenCalledWith('turns:u1', AGENT_TURNS_PER_DAY, 86_400);
  });

  it('a versão do prompt muda quando o texto das ferramentas muda', async () => {
    const first = setup('Oi');
    await first.run();
    const second = setup('Oi');
    await second.run({ tools: [{ ...water, description: 'Outra descrição.' }] });
    expect(first.requests[0]?.promptVersion).not.toBe(second.requests[0]?.promptVersion);
  });

  it('reprovação da conferência extra pede correção; a ressalva só vai para o log', async () => {
    const { run, requests, logger } = setup('Registrei tudo', 'resposta longa');
    const review = vi.fn(async ({ reply }: Reply): Promise<Violation[]> =>
      reply.startsWith('Registrei') ? [{ path: 'acao', message: 'nada foi feito' }] : [],
    );
    const result = await run({ review });
    expect(requests).toHaveLength(2);
    expect(result).toMatchObject({
      output: { reply: 'resposta longa' },
      violations: [],
      corrected: true,
      costBrl: 0.02,
    });
    const events = logger.info.mock.calls.map(([fields]) => (fields as { event: string }).event);
    expect(events).toEqual(['agent_output_rejected', 'agent_output_advisories']);
  });

  it('na avaliação, usa a rota e a ficha pedidas e não liga a chamada a um aluno', async () => {
    const { run, requests } = setup('Oi');
    const result = await run({
      trial: { routeOverride: { ...route, model: 'de-teste' } },
      profileOverride: { agent: 'COMMUNICATION', version: 7, content: 'Ficha em teste.' },
    });
    expect(requests[0]).toMatchObject({
      userId: null,
      routeOverrides: [{ model: 'de-teste', reasoningEffort: 'low' }],
    });
    expect(requests[0]?.system).toContain('Ficha em teste.');
    expect(result).toMatchObject({
      promptVersion: requests[0]?.promptVersion,
      methodologyVersions: {},
      corrected: false,
      costBrl: 0.01,
    });
  });

  it('resposta vazia duas vezes fica sem saída e com a violação', async () => {
    const result = await setup('', '').run();
    expect(result.output).toBeNull();
    expect(result.violations).toHaveLength(1);
  });

  it('fornecedor fora do ar depois de uma escrita: erro junto do que já foi feito', async () => {
    const failure = new Error('fora');
    const result = await setup([waterCall], failure).run();
    expect(result.output).toBeNull();
    expect((result.error as Error).cause).toBe(failure);
    expect(result.effects.confirmations).toEqual(['500 ml anotados']);
  });
});
