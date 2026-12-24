import { describe, expect, it } from 'vitest';

import { composeSystem } from '../../../core/agents/prompt-context';
import { PRODUCT_BLOCK } from '../answer-v2-text';
import {
  AGENT_TASK_ID,
  AGENT_TOOLS_RULES,
  agentInputSchema,
  agentTaskFor,
} from './agent-chat-task';

const MAX_SYSTEM_CHARS = 30_000;

describe('tarefa do agente do chat', () => {
  it('reúne os especialistas dos dois assuntos e as regras de ação', () => {
    const task = agentTaskFor({
      topic: 'NUTRITION',
      alsoTopic: 'TRAINING',
      message: 'e o supino?',
    });
    expect(task.id).toBe(AGENT_TASK_ID);
    expect(task.instructions).toContain('Como especialista de nutrição');
    expect(task.instructions).toContain('Como especialista de treino');
    expect(task.instructions).toContain(AGENT_TOOLS_RULES);
    expect(task.methodology).toEqual(['NUTRITION', 'STRENGTH', 'COMMUNICATION']);
  });

  it('o mesmo assunto devolve a mesma tarefa, e pergunta do produto traz o bloco dele', () => {
    const plain = agentTaskFor({ topic: 'GENERAL', message: 'bebi água' });
    expect(agentTaskFor({ topic: 'GENERAL', message: 'comi pão' })).toBe(plain);
    expect(plain.instructions).not.toContain(PRODUCT_BLOCK);
    const product = agentTaskFor({ topic: 'GENERAL', message: 'me manda o link?' });
    expect(product.instructions).toContain(PRODUCT_BLOCK);
  });

  it('o prompt sem metodologia, ficha e persona cabe no orçamento e não tem travessão', () => {
    const task = agentTaskFor({ topic: 'NUTRITION', alsoTopic: 'TRAINING', message: 'e o link?' });
    const system = composeSystem(task as never, '');
    expect(system.length).toBeLessThan(MAX_SYSTEM_CHARS);
    expect(AGENT_TOOLS_RULES).not.toContain('\u2014');
  });

  it('a entrada aceita só sinais, perguntas e pendências', () => {
    expect(agentInputSchema.parse({ pending: ['à espera'], message: 'x' })).toEqual({
      pending: ['à espera'],
    });
  });
});
