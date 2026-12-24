import { describe, expect, it } from 'vitest';

import { answerTask, specialistAnswerTasks } from './tasks';

const state = {
  safety: { healthRecords: [{ kind: 'FOOD_ALLERGY', summary: 'leite (SEVERE_ALLERGY)' }] },
};
const tasks = [answerTask, ...Object.values(specialistAnswerTasks)];

describe('resposta do chat e alergia registrada', () => {
  it.each(tasks.map((task) => [task.id, task] as const))(
    '%s não sai com derivado do alérgeno',
    async (_id, task) => {
      const violations = async (reply: string) =>
        (
          await Promise.all(
            task.validators.map((validate) =>
              validate(
                { message: 'o que eu como?', topic: 'NUTRITION' },
                { reply, needsProfessional: false },
                { state, methodology: {} },
              ),
            ),
          )
        ).flat();

      expect(task.state).toContain('safety');
      expect(await violations('Junte 2 fatias de queijo.')).toEqual([
        { path: 'reply', message: expect.stringContaining('"queijo"') as string },
      ]);
      expect(await violations('Por causa da sua alergia, o queijo fica de fora.')).toEqual([]);
    },
  );
});
