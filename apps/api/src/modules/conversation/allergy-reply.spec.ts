import { describe, expect, it } from 'vitest';

import { isBlocking, type Validator } from '../../core/agents/agent-task';
import { agentTaskFor } from './agent/agent-chat-task';
import { answerTaskFor } from './answer-variants';
import { safeAnswerTask } from './safe-answer-task';
import { answerTask, specialistAnswerTasks } from './tasks';

const request = { topic: 'NUTRITION' as const, message: 'o que eu como?' };
const state = {
  safety: { healthRecords: [{ kind: 'FOOD_ALLERGY', summary: 'leite (SEVERE_ALLERGY)' }] },
};
const tasks = [
  answerTask,
  ...Object.values(specialistAnswerTasks),
  { ...answerTaskFor('v2', request), id: 'resposta da v2' },
  agentTaskFor(request),
  safeAnswerTask,
].map((task) => [task.id, task] as const);

describe('resposta do chat e alergia registrada', () => {
  it.each(tasks)('%s não sai com derivado do alérgeno', async (_id, task) => {
    const blocked = async (reply: string) =>
      (
        await Promise.all(
          (task.validators as Validator<unknown, unknown>[]).map((validate) =>
            validate(request, { reply, needsProfessional: false }, { state, methodology: {} }),
          ),
        )
      )
        .flat()
        .filter(isBlocking);

    expect(task.state).toContain('safety');
    expect(await blocked('Junte 2 fatias de queijo.')).toEqual([
      { path: 'reply', message: expect.stringContaining('"queijo"') as string },
    ]);
    expect(await blocked('Por causa da sua alergia, o queijo fica de fora.')).toEqual([]);
  });
});
