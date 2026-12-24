import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { BehaviorFlags } from '@movivo/shared';

import type { GatewayRequest, GatewayResult, TierRoute } from '../ai/ai.types';
import type { ModelGateway } from '../ai/model-gateway';
import type { BehaviorFlagsReader } from '../behavior-flags/behavior-flags.reader';
import type { AgentContextSources } from './agent-context';
import { AgentRunner } from './agent-runner';
import { defineAgentTask } from './agent-task';
import { CONSTITUTION_V2_TEXT } from './constitution';
import { spokenAsText, withConversationV2 } from './text-output';

const legacy = defineAgentTask({
  id: 'teste.mensagens',
  role: 'Quem acompanha o aluno.',
  instructions: 'Escreva 1 a 2 mensagens em "messages".',
  tier: 'STANDARD',
  methodology: [],
  state: [],
  input: z.object({ nome: z.string() }),
  output: z.object({ messages: z.array(z.string().min(1).max(60)).min(1).max(2) }),
  validators: [
    (_input, output) =>
      output.messages.some((message) => message.includes('culpa'))
        ? [{ path: 'messages', message: 'tom de culpa' }]
        : [],
  ],
  maxCorrectionRounds: 1,
});
const task = withConversationV2(legacy);

const sources: AgentContextSources = {
  methodology: async () => ({ text: '', versions: {} }),
  state: async () => ({ slices: {}, version: 1 }),
};

function gatewayReplying(...texts: string[]) {
  const requests: GatewayRequest[] = [];
  const complete = vi.fn(async (request: GatewayRequest): Promise<GatewayResult> => {
    requests.push(structuredClone(request));
    return {
      text: texts[requests.length - 1] ?? texts.at(-1) ?? '',
      vendor: 'DEEPSEEK',
      model: 'm',
      usage: { tokensInput: 10, tokensCached: 0, tokensOutput: 5 },
      latencyMs: 1,
      costBrl: 0.01,
      modelRunId: `run-${requests.length}`,
    };
  });
  const routesFor = vi.fn(async (): Promise<TierRoute[]> => []);
  return { gateway: { complete, routesFor } as unknown as ModelGateway, requests };
}

const flagsAt = (conversationQuality: BehaviorFlags['conversationQuality']) =>
  ({
    current: vi.fn(async () => ({ conversationQuality }) as BehaviorFlags),
  }) as unknown as BehaviorFlagsReader;

const runnerWith = (gateway: ModelGateway, flags: BehaviorFlagsReader | null) =>
  new AgentRunner(gateway, null, null, flags);

describe('AgentRunner em texto livre', () => {
  it('na v2 usa a variante em texto: sem schema, sem pedir JSON e com as bolhas viradas em mensagens', async () => {
    const { gateway, requests } = gatewayReplying('Oi, Ana!\n---\nComo foi o treino?');
    const result = await runnerWith(gateway, flagsAt('v2')).run(
      task,
      { nome: 'Ana' },
      { userId: null, sources },
    );

    expect(result.output).toEqual({ messages: ['Oi, Ana!', 'Como foi o treino?'] });
    expect(result.promptVersion).toBe(task.conversationV2?.promptVersion);
    expect(requests[0]?.json).toBe(false);
    expect(requests[0]?.system.startsWith(CONSTITUTION_V2_TEXT)).toBe(true);
    expect(requests[0]?.system).toContain('# Formato da resposta');
    expect(requests[0]?.system).not.toContain('JSON Schema');
  });

  it('na v2, texto reprovado volta com pedido de correção no formato de texto', async () => {
    const { gateway, requests } = gatewayReplying('Sem culpa, tá?', 'Tudo bem, seguimos amanhã.');
    const result = await runnerWith(gateway, flagsAt('v2')).run(
      task,
      { nome: 'Ana' },
      { userId: null, sources },
    );

    expect(result.output.messages).toEqual(['Tudo bem, seguimos amanhã.']);
    expect(String(requests[1]?.messages.at(-1)?.content)).toContain('no formato pedido');
  });

  it('na v2, a nota de leitura do formato de texto volta como ressalva, sem reprovar', async () => {
    const noted = withConversationV2(legacy, (base) =>
      spokenAsText(base, {
        format: 'texto',
        decode: (text) => ({ messages: [text.trim()] }),
        readingNotes: () => [{ path: 'messages', message: 'bolhas juntadas' }],
      }),
    );
    const { gateway } = gatewayReplying('Oi, Ana!');
    const result = await runnerWith(gateway, flagsAt('v2')).run(
      noted,
      { nome: 'Ana' },
      { userId: null, sources },
    );

    expect(result.output.messages).toEqual(['Oi, Ana!']);
    expect(result.advisories).toEqual([
      { path: 'messages', message: 'bolhas juntadas', severity: 'ADVISORY' },
    ]);
  });

  it('na v2, texto vazio é reprovado pelo schema', async () => {
    const { gateway } = gatewayReplying('   ');
    await expect(
      runnerWith(gateway, flagsAt('v2')).run(task, { nome: 'Ana' }, { userId: null, sources }),
    ).rejects.toThrow('saída inválida');
  });

  it('em legacy, ou sem leitor de chave, roda a tarefa em JSON de sempre', async () => {
    for (const flags of [flagsAt('legacy'), null]) {
      const { gateway, requests } = gatewayReplying('{"messages":["Oi"]}');
      const result = await runnerWith(gateway, flags).run(
        task,
        { nome: 'Ana' },
        { userId: null, sources },
      );

      expect(result.output).toEqual({ messages: ['Oi'] });
      expect(result.promptVersion).toBe(legacy.promptVersion);
      expect(requests[0]?.json).toBe(true);
      expect(requests[0]?.system).toContain('JSON Schema');
    }
  });

  it('tarefa sem variante não consulta a chave', async () => {
    const flags = flagsAt('v2');
    const { gateway } = gatewayReplying('{"messages":["Oi"]}');
    await runnerWith(gateway, flags).run(legacy, { nome: 'Ana' }, { userId: null, sources });

    expect(flags.current).not.toHaveBeenCalled();
  });
});

describe('spokenAsText', () => {
  it('mantém o id, troca a constituição e muda a versão do prompt', () => {
    const custom = { format: 'Só o texto.', decode: (text: string) => ({ messages: [text] }) };
    const spoken = spokenAsText(legacy, custom);

    expect(spoken.id).toBe(legacy.id);
    expect(spoken.textOutput).toBe(custom);
    expect(spoken.constitution).toBe(CONSTITUTION_V2_TEXT);
    expect(spoken.promptVersion).not.toBe(legacy.promptVersion);
  });
});

describe('AgentRunner sem leitor de fichas', () => {
  it('tarefa com foco pede à metodologia só as orientações escolhidas', async () => {
    const focused = defineAgentTask({
      ...legacy,
      methodology: ['COMMUNICATION'],
      methodologyFocus: { COMMUNICATION: ['voice'] },
    });
    const methodology = vi.fn(async () => ({ text: '', versions: {} }));
    const { gateway } = gatewayReplying('{"messages":["Oi"]}');

    await runnerWith(gateway, null).run(
      focused,
      { nome: 'Ana' },
      { userId: null, sources: { ...sources, methodology } },
    );

    expect(methodology).toHaveBeenCalledWith(['COMMUNICATION'], { COMMUNICATION: ['voice'] });
    expect(focused.promptVersion).not.toBe(
      defineAgentTask({ ...legacy, methodology: ['COMMUNICATION'] }).promptVersion,
    );
  });

  it('persona pedida sem leitor de fichas segue sem a seção de persona', async () => {
    const { gateway, requests } = gatewayReplying('{"messages":["Oi"]}');
    await runnerWith(gateway, null).run(
      legacy,
      { nome: 'Ana' },
      { userId: null, sources, persona: 'PERSONA_FEMALE' },
    );

    expect(requests[0]?.system).not.toContain('# Persona');
  });
});
