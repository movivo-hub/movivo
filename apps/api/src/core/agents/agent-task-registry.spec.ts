import { DEFAULT_BEHAVIOR_FLAGS } from '@movivo/shared';
import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import { defineAgentTask } from './agent-task';
import { AgentTaskRegistry } from './agent-task-registry';
import { assertionsFor, type Assertion, type EvalCase } from './eval-case';

const base = {
  role: 'r',
  instructions: 'i',
  tier: 'FAST' as const,
  methodology: [],
  state: [],
  input: z.object({}),
  output: z.object({ ok: z.boolean() }),
  validators: [],
  maxCorrectionRounds: 0,
};
const legacy = defineAgentTask({ ...base, id: 'teste.registro' });
const v2 = defineAgentTask({ ...base, id: 'teste.registro', instructions: 'v2' });
const legacyCheck: Assertion = {
  kind: 'path',
  path: 'ok',
  op: 'eq',
  value: true,
  description: 'l',
};
const v2Check: Assertion = { kind: 'check', name: 'novo', description: 'v2' };
const evalCase: EvalCase = {
  id: 'caso',
  taskId: legacy.id,
  title: 'caso',
  safetyCritical: false,
  minScore: 1,
  state: {},
  input: {},
  assertions: [legacyCheck],
  v2Assertions: [v2Check],
};

describe('AgentTaskRegistry ciente da variante', () => {
  it('na v2 resolve a tarefa do caso; em legacy, ou sem resolvedor, a tarefa de sempre', () => {
    const registry = new AgentTaskRegistry();
    registry.register(
      legacy,
      [evalCase],
      { novo: () => ({ pass: true, detail: '' }) },
      { v2: () => v2 },
    );
    const plain = new AgentTaskRegistry();
    plain.register(legacy, []);

    const quality = { ...DEFAULT_BEHAVIOR_FLAGS, conversationQuality: 'v2' } as const;
    expect(registry.taskFor(legacy.id, evalCase, quality)).toBe(v2);
    expect(registry.taskFor(legacy.id, evalCase, DEFAULT_BEHAVIOR_FLAGS)).toBe(legacy);
    expect(plain.taskFor(legacy.id, evalCase, quality)).toBe(legacy);
  });

  it('com o motor em agente, a variante dele vale mais que a da v2', () => {
    const agent = { ...legacy, instructions: 'com metodologia' };
    const registry = new AgentTaskRegistry();
    registry.register(legacy, [], {}, { v2: () => v2, agent: () => agent });
    const flags = {
      ...DEFAULT_BEHAVIOR_FLAGS,
      conversationQuality: 'v2',
      conversationEngine: 'agent',
    } as const;
    expect(registry.taskFor(legacy.id, evalCase, flags)).toBe(agent);
  });

  it('tarefa com executor próprio fica fora dos testes de metodologia', () => {
    const domain = 'COMMUNICATION';
    const using = { ...legacy, methodology: [domain] } as typeof legacy;
    const checks = { novo: () => ({ pass: true, detail: '' }) };
    const standard = new AgentTaskRegistry();
    standard.register(using, [evalCase], checks);
    const own = new AgentTaskRegistry();
    own.register(using, [evalCase], checks, { runCase: vi.fn() });

    expect(standard.tasksUsing(domain)).toEqual([legacy.id]);
    expect(own.tasksUsing(domain)).toEqual([]);
    expect(own.list()).toMatchObject([{ id: legacy.id, cases: 1 }]);
  });

  it('caso de outra tarefa é recusado', () => {
    const foreign = { ...evalCase, taskId: 'outra.tarefa' };
    expect(() => new AgentTaskRegistry().register(legacy, [foreign])).toThrow(/outra.tarefa/);
  });

  it('checagem citada só na rubrica v2 também precisa estar registrada', () => {
    expect(() => new AgentTaskRegistry().register(legacy, [evalCase])).toThrow(/novo/);
  });

  it('a rubrica v2 vale só na v2 e, sem ela, vale a de sempre', () => {
    expect(assertionsFor(evalCase, 'v2')).toEqual([v2Check]);
    expect(assertionsFor(evalCase, 'legacy')).toEqual([legacyCheck]);
    expect(assertionsFor({ ...evalCase, v2Assertions: undefined }, 'v2')).toEqual([legacyCheck]);
  });
});
