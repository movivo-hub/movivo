import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type { BehaviorFlags } from '@movivo/shared';

import type { GatewayRequest, GatewayResult, MessagePart } from '../ai/ai.types';
import type { ModelGateway } from '../ai/model-gateway';
import type { BehaviorFlagsReader } from '../behavior-flags/behavior-flags.reader';
import type { AgentContextSources } from './agent-context';
import { AgentRunner } from './agent-runner';
import { defineAgentTask } from './agent-task';
import { TURNS_NOTE } from './conversation-turns';
import { SHEET_TITLE } from './student-sheet';

const task = defineAgentTask({
  id: 'teste.turnos',
  role: 'Quem acompanha o aluno.',
  instructions: 'Responda.',
  tier: 'STANDARD',
  methodology: [],
  state: ['goals', 'conversation'],
  input: z.object({ message: z.string() }),
  output: z.object({ reply: z.string() }),
  validators: [],
  maxCorrectionRounds: 0,
  conversationMode: 'turns',
});

const WINDOW = {
  turns: [
    {
      from: 'coach',
      at: '2026-12-18 07:00',
      agoMinutes: 60,
      text: 'Bom dia, Ana Paula Leite!',
    },
    { from: 'student', at: '2026-12-18 07:30', agoMinutes: 30, text: 'posso correr hoje?' },
  ],
  summary: 'Combinamos treinar cedo.',
};

function sourcesWith() {
  const state = vi.fn(async (slices: readonly string[]) => ({
    slices: Object.fromEntries(
      slices.map((slice) => [
        slice,
        slice === 'conversationWindow' ? WINDOW : slice === 'goals' ? {} : { turns: WINDOW.turns },
      ]),
    ),
    version: 1,
    identity: { fullName: 'Ana Paula Leite' },
  }));
  const sources: AgentContextSources = {
    methodology: async () => ({ text: '', versions: {} }),
    state,
  };
  return { sources, state };
}

function gateway() {
  const requests: GatewayRequest[] = [];
  const complete = vi.fn(async (request: GatewayRequest): Promise<GatewayResult> => {
    requests.push(structuredClone(request));
    return {
      text: '{"reply":"Pode, sim."}',
      vendor: 'DEEPSEEK',
      model: 'm',
      usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
      latencyMs: 1,
      costBrl: 0.01,
      modelRunId: 'run-1',
    };
  });
  return {
    gateway: { complete, routesFor: vi.fn(async () => []) } as unknown as ModelGateway,
    requests,
  };
}

const flagsAt = (conversationContext: BehaviorFlags['conversationContext']) =>
  ({
    current: vi.fn(
      async () => ({ conversationQuality: 'legacy', conversationContext }) as BehaviorFlags,
    ),
  }) as unknown as BehaviorFlagsReader;

describe('AgentRunner com a conversa em turnos', () => {
  it('com a chave em turns, a conversa vai como mensagens reais antes dos dados', async () => {
    const { gateway: g, requests } = gateway();
    const { sources, state } = sourcesWith();

    const result = await new AgentRunner(g, null, null, flagsAt('turns')).run(
      task,
      { message: 'posso correr hoje?' },
      { userId: 'u1', sources },
    );

    expect(state).toHaveBeenCalledWith(['goals', 'conversationWindow']);
    const [sheet, coach, student] = requests[0]?.messages ?? [];
    const sheetText = (sheet?.content as MessagePart[])[0];
    expect(sheetText).toMatchObject({ type: 'text', cache: true });
    expect(sheetText?.type === 'text' && sheetText.text).toContain(SHEET_TITLE);
    expect(sheetText?.type === 'text' && sheetText.text).toContain('Combinamos treinar cedo.');
    expect(coach).toEqual({ role: 'assistant', content: 'Bom dia, Ana!' });
    expect(student?.role).toBe('user');
    const [said, data] = student?.content as MessagePart[];
    expect(said).toEqual({ type: 'text', text: '[2026-12-18 07:30] posso correr hoje?' });
    expect(data?.type === 'text' && data.text).toMatch(/^<dados>\n# Hoje/);
    expect(requests[0]?.system.endsWith(TURNS_NOTE)).toBe(true);
    expect(result.promptVersion).toBe(`${task.promptVersion}.turns`);
  });

  it('com imagem anexada, a última fala do aluno, o dia e a imagem vão juntos', async () => {
    const { gateway: g, requests } = gateway();
    const { sources } = sourcesWith();
    const image = { type: 'image', mediaType: 'image/png', base64: 'AAAA' } as const;

    await new AgentRunner(g, null, null, flagsAt('turns')).run(
      task,
      { message: 'olha meu prato' },
      { userId: 'u1', sources, images: [image] },
    );

    const parts = requests[0]?.messages.at(-1)?.content as MessagePart[];
    expect(parts.map((part) => part.type)).toEqual(['text', 'text', 'image']);
  });

  it('em legacy, a imagem vai junto dos dados na mensagem única', async () => {
    const { gateway: g, requests } = gateway();
    const { sources } = sourcesWith();
    const image = { type: 'image', mediaType: 'image/png', base64: 'AAAA' } as const;

    await new AgentRunner(g, null, null, flagsAt('legacy')).run(
      task,
      { message: 'olha meu prato' },
      { userId: 'u1', sources, images: [image] },
    );

    expect(requests[0]?.messages).toHaveLength(1);
    const parts = requests[0]?.messages[0]?.content as MessagePart[];
    expect(parts.map((part) => part.type)).toEqual(['text', 'image']);
  });

  it('em legacy, ou em tarefa que não declara turnos, tudo segue como antes', async () => {
    for (const [runTask, flags] of [
      [task, flagsAt('legacy')],
      [defineAgentTask({ ...task, conversationMode: undefined }), flagsAt('turns')],
      [task, null],
    ] as const) {
      const { gateway: g, requests } = gateway();
      const { sources, state } = sourcesWith();

      const result = await new AgentRunner(g, null, null, flags).run(
        runTask,
        { message: 'oi' },
        { userId: 'u1', sources },
      );

      expect(state).toHaveBeenCalledWith(['goals', 'conversation']);
      expect(requests[0]?.messages).toHaveLength(1);
      expect(requests[0]?.system).not.toContain(TURNS_NOTE);
      expect(result.promptVersion).toBe(runTask.promptVersion);
    }
  });
});
