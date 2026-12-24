import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import {
  type GatewayRequest,
  type GatewayResult,
  type TierRoute,
  TierUnavailableError,
} from '../ai/ai.types';
import type { AgentContextSources } from './agent-context';
import { AgentRunner, AgentTaskError } from './agent-runner';
import { defineAgentTask } from './agent-task';
import { JSON_FORMAT_RULE, TEXT_FORMAT_RULE } from './constitution';

const plain = {
  id: 'teste.bloco',
  role: 'Treinador de teste.',
  instructions: 'Monte o bloco.',
  tier: 'REASONING' as const,
  methodology: [],
  state: [],
  input: z.object({ dias: z.number().int() }),
  output: z.object({ sessoes: z.number().int().max(3) }),
  validators: [],
  reasoningEffort: 'high' as const,
  maxCorrectionRounds: 1,
};
const task = defineAgentTask({ ...plain, draftFormat: 'Rascunhe as sessões.' });

const route = (vendor: TierRoute['vendor'], model: string): TierRoute => ({
  vendor,
  model,
  maxOutputTokens: 12_000,
  timeoutMs: 180_000,
  temperature: 0.3,
  vision: false,
});
const DEEPSEEK = route('DEEPSEEK', 'deepseek-v4-pro');
const CLAUDE = route('ANTHROPIC', 'claude-sonnet-4-5');
const GPT = route('OPENAI', 'gpt-4.1');

type Reply = string | Error | Partial<GatewayResult>;

const offline = () => new TierUnavailableError('REASONING', 'fora');
const VALID = '{"sessoes":3}';
const INVALID = '{"sessoes":9}';

function setup(routes: TierRoute[], replies: Reply[], engine: 'agent' | 'routes' | null = 'agent') {
  const requests: GatewayRequest[] = [];
  const stateReads = vi.fn(async () => ({ slices: {}, version: 1 }));
  const gateway = {
    routesFor: async () => routes,
    complete: async (request: GatewayRequest) => {
      requests.push(structuredClone(request));
      const reply = replies[requests.length - 1] ?? VALID;
      if (reply instanceof Error) throw reply;
      return {
        text: '',
        costBrl: 0.01,
        modelRunId: `run-${requests.length}`,
        ...(typeof reply === 'string' ? { text: reply } : reply),
      };
    },
  };
  const flags = {
    current: async () => ({ ...DEFAULT_BEHAVIOR_FLAGS, conversationEngine: engine }),
  };
  const runner = new AgentRunner(gateway as never, null, null, engine ? (flags as never) : null);
  const sources: AgentContextSources = {
    methodology: async () => ({ text: '', versions: {} }),
    state: stateReads,
  };
  const run = (options: { routeOverride?: TierRoute } = {}, requested = task) =>
    runner.run(requested, { dias: 3 }, { userId: null, sources, ...options });
  const steps = () =>
    requests.map((r) => [
      (r.routeOverride ? [r.routeOverride] : (r.routeOverrides ?? []))
        .map((x) => x.model)
        .join('+'),
      r.routeReason ?? 'direto',
    ]);
  return { run, requests, steps, stateReads };
}

describe('rascunho em texto antes do JSON', () => {
  it('rota que não raciocina rascunha em texto e converte na mesma rota, com os limites originais', async () => {
    const { run, requests, stateReads } = setup([GPT], ['Sessão A, 3 vezes.', VALID]);
    const result = await run();

    const [draft, format] = requests as [GatewayRequest, GatewayRequest];
    expect(draft).toMatchObject({ json: false, routeReason: 'rascunho', routeOverride: GPT });
    expect(draft.system).toContain('Rascunhe as sessões.');
    expect(draft.system).toContain(TEXT_FORMAT_RULE);
    expect(draft.system).not.toContain(JSON_FORMAT_RULE);
    expect(draft.system).not.toContain('Schema da resposta');
    expect(format).toMatchObject({ json: true, routeReason: 'formato', routeOverride: GPT });
    expect(format.system).toContain('Schema da resposta');
    expect(format.messages.slice(0, 2)).toEqual([
      draft.messages[0],
      { role: 'assistant', content: 'Sessão A, 3 vezes.' },
    ]);
    expect(String(format.messages[2]?.content)).toContain('a correção valem mais');
    expect(result).toMatchObject({
      output: { sessoes: 3 },
      modelRunIds: ['run-1', 'run-2'],
      correctionRounds: 0,
      costBrl: 0.02,
      promptVersion: `${task.promptVersion}.draft`,
    });
    expect(stateReads).toHaveBeenCalledTimes(1);
  });

  it('com todas as rotas raciocinando há uma etapa só, igual a hoje', async () => {
    const { run, requests, steps } = setup([DEEPSEEK, CLAUDE], [VALID]);
    const result = await run();
    expect(steps()).toEqual([['deepseek-v4-pro+claude-sonnet-4-5', 'direto']]);
    expect(requests[0]?.routeOverrides?.every((r) => r.reasoningEffort === 'high')).toBe(true);
    expect(result.promptVersion).toBe(task.promptVersion);
  });

  it('a ordem do painel vale: quem raciocina junto, e a rota sem raciocínio só depois', async () => {
    const { run, steps } = setup([DEEPSEEK, CLAUDE, GPT], [offline(), 'rascunho', VALID]);
    await run();
    expect(steps()).toEqual([
      ['deepseek-v4-pro+claude-sonnet-4-5', 'direto'],
      ['gpt-4.1', 'rascunho'],
      ['gpt-4.1', 'formato'],
    ]);
  });

  it('rota sem raciocínio no meio separa os grupos', async () => {
    const { run, steps } = setup([DEEPSEEK, GPT, CLAUDE], [offline(), offline(), VALID]);
    await run();
    expect(steps()).toEqual([
      ['deepseek-v4-pro', 'direto'],
      ['gpt-4.1', 'rascunho'],
      ['claude-sonnet-4-5', 'direto'],
    ]);
  });

  it('todas indisponíveis sobem o erro de nível indisponível, e outro erro não troca de grupo', async () => {
    const last = offline();
    await expect(setup([DEEPSEEK, GPT], [offline(), last]).run()).rejects.toBe(last);
    const broken = new Error('pedido inválido');
    const { run, requests } = setup([DEEPSEEK, GPT], [broken]);
    await expect(run()).rejects.toBe(broken);
    expect(requests).toHaveLength(1);
  });

  it('reprovada nos validadores, a rota que já tentou não roda outra vez', async () => {
    const { run, steps } = setup(
      [DEEPSEEK, GPT],
      [offline(), 'rascunho', INVALID, '{"sessoes":8}'],
    );
    await expect(run()).rejects.toBeInstanceOf(AgentTaskError);
    expect(steps().map(([model]) => model)).toEqual([
      'deepseek-v4-pro',
      'gpt-4.1',
      'gpt-4.1',
      'gpt-4.1',
    ]);
  });

  it('correção depois da conversão continua marcada e mantém o rascunho na conversa', async () => {
    const { run, requests } = setup([GPT], ['rascunho', INVALID, VALID]);
    const result = await run();
    expect(result.correctionRounds).toBe(1);
    expect(requests[2]).toMatchObject({ routeReason: 'formato', correction: true });
    expect(requests[2]?.messages).toHaveLength(5);
    const executions = new Set(requests.map((request) => request.executionId));
    expect(executions.size).toBe(1);
    expect([...executions][0]).toEqual(expect.any(String));
  });

  it.each([
    ['vazio', { text: '  ' }],
    ['cortado', { text: 'Sessão A, 3 ve', truncated: true }],
  ])('rascunho %s é descartado e a tarefa segue direto no JSON', async (_name, draft) => {
    const { run, requests } = setup([GPT], [draft, VALID]);
    const result = await run();
    expect(requests[1]?.messages).toHaveLength(1);
    expect(requests[1]).not.toHaveProperty('routeReason');
    expect(result.promptVersion).toBe(task.promptVersion);
    expect(result.modelRunIds).toHaveLength(2);
  });

  it('rota fixada sem esforço também rascunha; com esforço, não', async () => {
    const bare = setup([], ['rascunho', VALID]);
    await bare.run({ routeOverride: DEEPSEEK });
    expect(bare.steps().map(([, reason]) => reason)).toEqual(['rascunho', 'formato']);
    const thinking = setup([], [VALID]);
    await thinking.run({ routeOverride: { ...DEEPSEEK, reasoningEffort: 'high' } });
    expect(thinking.requests).toHaveLength(1);
  });

  it('sem a chave, sem leitor de chaves ou sem formato de rascunho, tudo como hoje', async () => {
    for (const engine of ['routes', null] as const) {
      const { run, steps } = setup([DEEPSEEK, GPT], [VALID], engine);
      await run();
      expect(steps()).toEqual([['deepseek-v4-pro+gpt-4.1', 'direto']]);
    }
    const { run, steps } = setup([DEEPSEEK, GPT], [VALID]);
    await run({}, defineAgentTask(plain));
    expect(steps()).toEqual([['deepseek-v4-pro+gpt-4.1', 'direto']]);
  });

  it('o formato do rascunho não muda a versão do prompt', () => {
    expect(defineAgentTask(plain).promptVersion).toBe(task.promptVersion);
  });
});
