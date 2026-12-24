import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { GatewayRequest, GatewayResult, TierRoute } from '../../core/ai/ai.types';
import type { ModelGateway } from '../../core/ai/model-gateway';
import { AgentRunner } from '../../core/agents/agent-runner';
import { defineAgentTask } from '../../core/agents/agent-task';
import { AgentTaskRegistry, type CaseRunner } from '../../core/agents/agent-task-registry';
import type { EvalCase } from '../../core/agents/eval-case';
import type { TenantDatabase } from '../../core/database/tenant-database.service';
import type { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import { EvaluationService } from './evaluation.service';

const task = defineAgentTask({
  id: 'teste.frequencia',
  role: 'Treinador de teste.',
  instructions: 'Proponha sessões por semana.',
  tier: 'STANDARD',
  methodology: ['STRENGTH'],
  state: ['availability'],
  input: z.object({}),
  output: z.object({ sessoes: z.number().int(), modalidade: z.string() }),
  validators: [],
  maxCorrectionRounds: 0,
});

const evalCase = (id: string, extra: Partial<EvalCase> = {}): EvalCase => ({
  id,
  taskId: task.id,
  title: id,
  safetyCritical: false,
  minScore: 1,
  state: { availability: { dias: 3 }, goals: { segredo: 'não pedido pela tarefa' } },
  methodology: { STRENGTH: 'No máximo 3 sessões.' },
  input: {},
  assertions: [
    { kind: 'path', path: 'sessoes', op: 'lte', value: 3, description: 'respeita os 3 dias' },
    { kind: 'check', name: 'forca', description: 'é musculação' },
  ],
  ...extra,
});

interface SetupOptions {
  flags?: BehaviorFlagsReader;
  v2Task?: typeof task;
  extraCases?: EvalCase[];
  runCase?: CaseRunner;
}

function setup(replies: string[], options: SetupOptions = {}) {
  const requests: GatewayRequest[] = [];
  const gateway = {
    complete: vi.fn(async (request: GatewayRequest): Promise<GatewayResult> => {
      requests.push(request);
      return {
        text: replies[requests.length - 1] ?? '{}',
        vendor: 'OPENAI',
        model: 'm',
        usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
        latencyMs: 1,
        costBrl: 0.02,
        modelRunId: `run-${requests.length}`,
      };
    }),
    routesFor: vi.fn(async () => []),
  } as unknown as ModelGateway;
  const registry = new AgentTaskRegistry();
  const { v2Task } = options;
  registry.register(
    task,
    [evalCase('dentro-do-limite'), evalCase('estoura-o-limite'), ...(options.extraCases ?? [])],
    {
      forca: (output) => ({
        pass: (output as { modalidade: string }).modalidade === 'STRENGTH',
        detail: 'modalidade',
      }),
    },
    { v2: v2Task ? () => v2Task : undefined, runCase: options.runCase },
  );
  const inserted: unknown[] = [];
  const db = {
    runAsSystem: async (cb: (tx: unknown) => Promise<unknown>) =>
      cb({
        insert: () => ({
          values: (row: unknown) => {
            inserted.push(row);
            return { returning: async () => [{ id: 'eval-run-1' }] };
          },
        }),
      }),
  } as unknown as TenantDatabase;
  const service = new EvaluationService(
    registry,
    new AgentRunner(gateway),
    db,
    CONFIG as never,
    null,
    options.flags ?? null,
  );
  return { service, requests, inserted };
}

const CONFIG = {
  llm: {
    primaryModel: 'deepseek-v4-pro',
    fallbackModel: 'gpt-4.1',
    secondaryFallbackModel: 'claude-sonnet-4-5',
    evalModel: 'deepseek-flash',
  },
};

const v2Flags = {
  current: vi.fn(async () => ({ conversationQuality: 'v2' })),
} as unknown as BehaviorFlagsReader;

describe('EvaluationService', () => {
  it('na v2 avalia a variante do caso com a rubrica v2', async () => {
    const v2Task = defineAgentTask({ ...task, instructions: 'Proponha na v2.' });
    const v2Case = evalCase('na-v2', {
      v2Assertions: [
        { kind: 'path', path: 'sessoes', op: 'eq', value: 4, description: 'rubrica v2' },
      ],
    });
    const { service, requests } = setup(['{"sessoes":4,"modalidade":"RUNNING"}'], {
      flags: v2Flags,
      v2Task,
      extraCases: [v2Case],
    });

    const summary = await service.evaluate(task.id, { caseIds: ['na-v2'] });

    expect(summary.results[0]?.assertions.map((a) => a.description)).toEqual(['rubrica v2']);
    expect(summary.passed).toBe(true);
    expect(requests[0]?.system).toContain('Proponha na v2.');
  });

  it('roda cada caso, aplica asserções e grava o resultado com custo', async () => {
    const { service, requests, inserted } = setup([
      '{"sessoes":3,"modalidade":"STRENGTH"}',
      '{"sessoes":5,"modalidade":"STRENGTH"}',
    ]);
    const summary = await service.evaluate(task.id);
    expect(summary).toMatchObject({ casesTotal: 2, casesPassed: 1, passed: false });
    expect(summary.results[1]?.assertions.find((a) => !a.pass)?.description).toBe(
      'respeita os 3 dias',
    );
    expect(summary.costBrl).toBeCloseTo(0.04);
    expect(Object.values(summary.outputs)).toEqual([
      { sessoes: 3, modalidade: 'STRENGTH' },
      { sessoes: 5, modalidade: 'STRENGTH' },
    ]);
    expect(inserted[0]).not.toHaveProperty('outputs');
    expect(inserted[0]).toMatchObject({ taskId: task.id, promptVersion: task.promptVersion });
    const sent = String(requests[0]?.messages[0]?.content);
    expect(sent).toContain('"availability"');
    expect(sent).not.toContain('segredo');
    expect(requests[0]?.system).toContain('No máximo 3 sessões.');
  });

  it('tarefa com executor próprio usa ele, com as fontes do caso e a rota pedida', async () => {
    const runCase = vi.fn<CaseRunner>(async (_evalCase, { sources }) => ({
      output: { sessoes: 3, modalidade: 'STRENGTH', visto: await sources.state(['availability']) },
      correctionRounds: 1,
      costBrl: 0.5,
      promptVersion: 'v9',
      methodologyVersions: { STRENGTH: 4 },
    }));
    const { service, requests, inserted } = setup([], { runCase });
    const routeOverride = { vendor: 'DEEPSEEK', model: 'm' } as TierRoute;
    const summary = await service.evaluate(task.id, {
      caseIds: ['dentro-do-limite'],
      routeOverride,
    });
    expect(requests).toEqual([]);
    expect(runCase.mock.calls[0]?.[1].routeOverride).toBe(routeOverride);
    expect(summary).toMatchObject({
      passed: true,
      costBrl: 0.5,
      results: [{ correctionRounds: 1 }],
    });
    expect(inserted[0]).toMatchObject({
      promptVersion: 'v9',
      methodologyVersions: { STRENGTH: 4 },
    });
  });

  it('imagem do caso vai junto no pedido ao modelo', async () => {
    const image = { mediaType: 'image/png' as const, base64: 'aW1n' };
    const { service, requests } = setup(['{"sessoes":3,"modalidade":"STRENGTH"}'], {
      extraCases: [evalCase('com-imagem', { images: [image] })],
    });
    await service.evaluate(task.id, { caseIds: ['com-imagem'] });
    expect(JSON.stringify(requests[0]?.messages)).toContain('aW1n');
  });

  it('caso cuja execução falha conta como reprovado, com o motivo', async () => {
    const { service } = setup(['isso não é json']);
    const summary = await service.evaluate(task.id, { caseIds: ['dentro-do-limite'] });
    expect(summary.passed).toBe(false);
    expect(summary.results[0]?.error).toContain('saída inválida');
  });

  it('o registro recusa caso com checagem que a tarefa não registrou', () => {
    const registry = new AgentTaskRegistry();
    expect(() => registry.register(task, [evalCase('x')])).toThrow('checagem "forca"');
  });
});
