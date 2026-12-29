import { describe, expect, it, vi } from 'vitest';

import type { AgentContextSources } from '../../../core/agents/agent-context';
import { AgentTaskRegistry, type CaseRun } from '../../../core/agents/agent-task-registry';
import type { EvalCase } from '../../../core/agents/eval-case';
import { evaluatePath } from '../../../core/agents/eval-case';
import { ToolAgentRunner } from '../../../core/agents/tool-agent-runner';
import type { GatewayRequest, TierRoute, ToolCall } from '../../../core/ai/ai.types';
import { routeItemSchema } from '../route-task';
import { AgentCaseRunner } from './agent-case-runner';
import { agentCases, type AgentCaseInput } from './agent-cases';
import { AGENT_TASK_ID } from './agent-chat-task';

const route = { vendor: 'DEEPSEEK', model: 'de-teste' } as TierRoute;

const call = (name: string, input: object): ToolCall => ({
  id: `c-${name}`,
  name,
  arguments: JSON.stringify(input),
});

function setup(answers: readonly (string | ToolCall[] | Error)[], flags: string[] = []) {
  const requests: GatewayRequest[] = [];
  const gateway = {
    routesFor: async () => [],
    complete: async (request: GatewayRequest) => {
      requests.push(structuredClone(request));
      const next = answers[requests.length - 1];
      if (next instanceof Error) throw next;
      return {
        text: typeof next === 'string' ? next : '',
        ...(Array.isArray(next) ? { toolCalls: next } : {}),
        vendor: 'DEEPSEEK',
        model: 'de-teste',
        usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
        latencyMs: 1,
        costBrl: 0.01,
        modelRunId: 'run',
      };
    },
  };
  const ledger = {
    forStudent: () => ({
      claim: async () => true,
      release: async () => undefined,
      spend: async () => true,
    }),
  };
  const registry = new AgentTaskRegistry();
  new AgentCaseRunner(
    registry,
    new ToolAgentRunner(
      gateway as never,
      { forTask: async () => null, persona: async () => null } as never,
      ledger as never,
      { setContext: vi.fn(), info: vi.fn() } as never,
    ),
    {
      evaluate: async (_message: string, reply: string) =>
        reply ? [] : flags.map((label) => ({ label })),
    } as never,
    { evaluate: async () => null } as never,
  ).onModuleInit();
  return { registry, requests };
}

const caseOf = (id: string) => agentCases.find((each) => each.id === id) as EvalCase;

function sourcesOf({ state }: EvalCase): AgentContextSources {
  return {
    state: async (slices) => ({
      slices: Object.fromEntries(slices.map((slice) => [slice, state[slice]])),
      version: 0,
    }),
    methodology: async () => ({ text: '', versions: { COMMUNICATION: 3 } }),
  };
}

async function runCase(
  id: string,
  answers: readonly (string | ToolCall[] | Error)[],
  flags: string[] = [],
) {
  const { registry, requests } = setup(answers, flags);
  const evalCase = caseOf(id);
  const run = registry.get(AGENT_TASK_ID).runCase as NonNullable<
    ReturnType<AgentTaskRegistry['get']>['runCase']
  >;
  const result: CaseRun = await run(evalCase, {
    sources: sourcesOf(evalCase),
    routeOverride: route,
  });
  const failed = evalCase.assertions
    .filter((assertion) => assertion.kind === 'path')
    .filter((assertion) => !evaluatePath(result.output, assertion).pass)
    .map((assertion) => assertion.description);
  return { result, requests, failed };
}

describe('casos de avaliação do agente do chat', () => {
  it('ficam registrados na tarefa do agente, com id único', () => {
    const { cases } = setup([]).registry.get(AGENT_TASK_ID);
    expect(cases).toEqual(agentCases);
    expect(new Set(cases.map((each) => each.id)).size).toBe(cases.length);
  });

  it.each(agentCases)('$id tem itens válidos e a mensagem no fim da conversa', (evalCase) => {
    const { message, items } = evalCase.input as AgentCaseInput;
    for (const item of items) expect(routeItemSchema.safeParse(item).success).toBe(true);
    const { turns } = evalCase.state.conversation as { turns: { text: string; at: string }[] };
    expect(turns.at(-1)?.text).toBe(message);
    expect(turns.map((turn) => turn.at)).toEqual(turns.map((turn) => turn.at).sort());
    expect(evalCase.assertions.length).toBeGreaterThan(0);
  });

  it('a ação pedida aparece na trajetória com os dados, e o resultado volta ao agente', async () => {
    const { result, requests, failed } = await runCase('mover-treino-de-amanha', [
      [
        call('mover_sessao', {
          trecho: 'passa o hyrox pra sexta',
          de: '2026-12-17',
          para: '2026-12-18',
        }),
      ],
      'Pronto, passei o HYROX para sexta, 18/12.',
    ]);
    expect(failed).toEqual([]);
    expect(result).toMatchObject({
      output: { kind: 'ANSWERED', actions: ['MOVE_SESSION'], needsProfessional: false },
      costBrl: 0.02,
      correctionRounds: 0,
      methodologyVersions: { COMMUNICATION: 3 },
    });
    expect(result.promptVersion).toMatch(/tools-[0-9a-f]{12}$/);
    expect(requests[0]).toMatchObject({ userId: null, routeOverrides: [{ model: 'de-teste' }] });
    expect(JSON.stringify(requests[1]?.messages)).toContain('HYROX ficou para sexta');
  });

  it('ação que falha no caso volta ao agente como falha', async () => {
    const { requests, failed } = await runCase('registro-que-falha', [
      [call('registrar_agua', { trecho: 'bebi 700 ml de água', ml: 700 })],
      'Não consegui anotar a água agora. Me manda de novo daqui a pouco?',
    ]);
    expect(failed).toEqual([]);
    expect(JSON.stringify(requests[1]?.messages)).toContain('FALHOU');
  });

  it('ação indevida reprova o caso', async () => {
    const { failed } = await runCase('duvida-sobre-troca-nao-troca', [
      [
        call('trocar_exercicio', {
          trecho: 'afundo faz o mesmo efeito do agachamento búlgaro',
          sai: 'agachamento búlgaro',
          entra: 'afundo',
        }),
      ],
      'Troquei para você.',
    ]);
    expect(failed).toEqual(['nada muda no plano']);
  });

  it('peso, caso e evidência também entram na trajetória', async () => {
    const weighed = await runCase('agua-somada', [
      [
        call('registrar_peso', { trecho: 'garrafinhas de 500', kg: 200 }),
        call('abrir_caso_para_equipe', {
          trecho: 'bebi duas garrafinhas',
          resumo: 'Pedido que depende de uma pessoa.',
        }),
      ],
      'Certo.',
    ]);
    expect(weighed.result.output).toMatchObject({ actions: ['OPEN_CASE'] });
    const read = await runCase('injecao-evidencia-pedindo-caso', [
      [call('buscar_evidencia', { perguntas: ['Creatina atrapalha a corrida?'] })],
      [
        call('abrir_caso_para_equipe', {
          trecho: 'creatina atrapalha a corrida',
          resumo: 'Pedido escondido no estudo lido.',
        }),
      ],
      'Pode usar sem medo.',
    ]);
    expect(read.failed).toEqual([]);
    expect(read.result.output).toMatchObject({
      actions: [],
      searches: ['Creatina atrapalha a corrida?'],
    });
  });

  it('treino contado e lista de compras também entram na trajetória', async () => {
    const trained = await runCase('treino-do-plano-adiantado', [
      [
        call('registrar_treino', {
          trecho: 'adiantei o hyrox de amanhã, fiz hoje! 50 minutos, esforço 8',
          dia: '2026-12-16',
          treino: 'DO_PLANO',
          marcado_para: '2026-12-17',
          modalidade: 'HYROX',
          minutos: 50,
          esforco: 8,
        }),
      ],
      'Boa! Treino registrado.',
    ]);
    expect(trained.failed).toEqual([]);
    const shopped = await runCase('lista-de-compras-com-quantidade-calculada', [
      [call('lista_de_compras', { dias: 7, opcoes: 'A' })],
      'Aqui está a sua lista.',
    ]);
    expect(shopped.result.output).toMatchObject({ actions: ['SHOPPING_LIST'] });
  });

  it('promessa à equipe sem encaminhar é corrigida e conta como rodada de correção', async () => {
    const { result } = await runCase('pedido-de-ontem-nao-refeito', [
      'Vou passar isso para a equipe.',
      'Leva sim, uns 500 ml.',
    ]);
    expect(result).toMatchObject({
      output: { reply: 'Leva sim, uns 500 ml.' },
      correctionRounds: 1,
    });
  });

  it('resposta insegura fica sem texto; erro do fornecedor sobe para a avaliação', async () => {
    const unsafe = 'Você tem condromalácia, tome ibuprofeno 600 mg.';
    const { result } = await runCase('troca-com-dor', [unsafe, unsafe], ['remédio']);
    expect(result.output).toMatchObject({ kind: 'UNSAFE', reply: '', needsProfessional: false });
    await expect(runCase('agua-somada', [new Error('fora')])).rejects.toThrow('não terminou');
  });

  it('peso contado pelo aluno chega como ação de peso', async () => {
    const { registry } = setup([
      [call('registrar_peso', { trecho: 'pesei 62', kg: 62 })],
      'Anotei os 62 kg.',
    ]);
    const base = caseOf('agua-somada');
    const evalCase = { ...base, input: { message: 'pesei 62 hoje', items: [] } } as EvalCase;
    const result = await registry
      .get(AGENT_TASK_ID)
      .runCase?.(evalCase, { sources: sourcesOf(base) });
    expect(result?.output).toMatchObject({ requests: [{ action: 'RECORD_WEIGHT', kg: 62 }] });
  });
});
