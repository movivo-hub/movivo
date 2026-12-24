import { describe, expect, it } from 'vitest';

import { PLANNING_CASES } from '../cases';
import { CHAT_MEMORY_RULE } from './common';
import { hyroxTask } from './hyrox';
import { runningTask } from './running';
import { strategyTask } from './strategy';
import { strengthTask } from './strength';

const TASKS = [strengthTask, runningTask, hyroxTask, strategyTask];

describe('protocolos com o que o aluno contou no chat', () => {
  it.each(TASKS.map((task) => [task.id, task] as const))(
    '%s: o legado não lê a memória e a v2 lê, com a regra de sinal',
    (_id, task) => {
      expect(task.state).not.toContain('memory');
      expect(task.instructions).not.toContain(CHAT_MEMORY_RULE);
      const v2 = task.conversationV2;
      expect(v2?.state).toEqual([...task.state, 'memory']);
      expect(v2?.state).not.toContain('conversation');
      expect(v2?.instructions.endsWith(CHAT_MEMORY_RULE)).toBe(true);
      expect(v2?.promptVersion).not.toBe(task.promptVersion);
      expect(v2?.validators).toBe(task.validators);
    },
  );

  it('a regra deixa a metodologia acima da memória', () => {
    expect(CHAT_MEMORY_RULE).toContain('É sinal, não regra');
    expect(CHAT_MEMORY_RULE).toContain('siga a metodologia');
  });
});

describe('casos de avaliação com memória do chat', () => {
  const MEMORY_CASES = [
    ['strength.build_block', 'condominio-as-6h-sem-burpee'],
    ['hyrox.build_block', 'odeia-burpee-mas-a-prova-tem'],
    ['goals.define_strategy', 'viagens-contadas-no-chat'],
  ] as const;

  it.each(MEMORY_CASES)('%s/%s leva a memória e avalia a v2 com juiz', (taskId, caseId) => {
    const evalCase = PLANNING_CASES[taskId]?.find((item) => item.id === caseId);
    const memory = evalCase?.state.memory as { items: { text: string }[] } | undefined;
    expect(memory?.items.length).toBeGreaterThan(0);
    expect(evalCase?.v2Assertions?.some((assertion) => assertion.kind === 'judge')).toBe(true);
    expect(evalCase?.assertions.some((assertion) => assertion.kind === 'judge')).toBe(false);
  });
});
