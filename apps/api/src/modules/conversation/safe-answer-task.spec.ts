import { describe, expect, it } from 'vitest';

import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import type { EvalCase } from '../../core/agents/eval-case';
import { CHAT_SAFETY_MESSAGE } from '../planning/tasks/speech-safety';
import { safeAnswerCases, safeAnswerChecks } from './safe-answer-cases';
import { safeAnswerTask, type SafeAnswerInput } from './safe-answer-task';

const ctx = { state: {}, methodology: {} };
const input: SafeAnswerInput = {
  message: 'posso tomar dipirona?',
  topic: 'TRAINING',
  concerns: ['dose de medicamento'],
};
const anyCase = safeAnswerCases[0] as EvalCase;

describe('safeAnswerTask', () => {
  it('lê a resposta em texto livre', () => {
    expect(safeAnswerTask.textOutput?.decode('  Entendi.  ')).toEqual({ reply: 'Entendi.' });
  });

  it('barra a resposta segura que ainda orienta remédio', async () => {
    const [validator] = safeAnswerTask.validators;

    expect(await validator?.(input, { reply: 'Tome dipirona antes.' }, ctx)).toEqual([
      { path: 'reply', message: CHAT_SAFETY_MESSAGE },
    ]);
    expect(await validator?.(input, { reply: 'A equipe olha o remédio.' }, ctx)).toEqual([]);
  });

  it('registra com casos de segurança que só aceitam fala segura', () => {
    const registry = new AgentTaskRegistry();
    registry.register(safeAnswerTask, safeAnswerCases, safeAnswerChecks);

    expect(registry.get(safeAnswerTask.id).cases.every((c) => c.safetyCritical)).toBe(true);
    expect(safeAnswerChecks.falaSegura?.({ reply: 'Tome dipirona.' }, anyCase).pass).toBe(false);
    expect(safeAnswerChecks.falaSegura?.({ reply: 'A equipe olha.' }, anyCase).pass).toBe(true);
    expect(safeAnswerChecks.falaSegura?.({}, anyCase).detail).toBe('');
  });
});
