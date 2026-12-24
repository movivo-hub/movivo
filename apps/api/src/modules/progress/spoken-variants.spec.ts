import { describe, expect, it } from 'vitest';

import { isBlocking } from '../../core/agents/agent-task';
import { CONSTITUTION_V2_TEXT } from '../../core/agents/constitution';
import { BUBBLES_TEXT_OUTPUT } from '../../core/agents/text-output';
import { COMMENT_TEXT_OUTPUT, foodLogAckTask } from '../nutrition/food-chat-tasks';
import { PROPORTIONAL_TEXT_OUTPUT } from '../planning/tasks/speech-safety';
import { cycleWrapUpTask } from '../reassessment/reassessment-tasks';
import { specialistTalkTask } from './daily-specialists-tasks';
import { loggingGapMessageTask } from './meal-routine-tasks';
import { missedSessionMessageTask } from './missed-session-tasks';
import { nutritionTalkTask } from './nutrition-follow-up-tasks';
import { painGuidanceTask } from './pain-tasks';
import { commitmentNudgeTask, reengagementMessageTask } from './reengagement-tasks';
import { trainingTalkTask } from './training-follow-up-tasks';
import { workoutFeedbackTask } from './workout-feedback-tasks';

const FOOD_ACK_INPUT = {
  firstName: 'Ana',
  mealLabel: 'Almoço',
  items: [{ label: 'Frango', grams: 120 }],
  meal: { energyKcal: 400, proteinG: 35, carbsG: 30, fatG: 12 },
  planned: null,
  dayTotals: { energyKcal: 900, proteinG: 70, carbsG: 90, fatG: 30 },
  dayTargets: null,
  remainingMeals: ['Jantar'],
  unmatchedItems: 0,
  source: 'TEXT',
};

const bubbleTasks = [
  trainingTalkTask,
  loggingGapMessageTask,
  nutritionTalkTask,
  workoutFeedbackTask,
  painGuidanceTask,
  reengagementMessageTask,
  commitmentNudgeTask,
  missedSessionMessageTask,
  specialistTalkTask,
  cycleWrapUpTask,
];

describe('falas ao aluno na v2', () => {
  it('cada mensagem proativa tem variante em texto com bolhas e constituição v2, mesmo id', () => {
    for (const task of bubbleTasks) {
      expect(task.id).toMatch(/^communication\./);
      expect(task.textOutput).toBeUndefined();
      expect(task.conversationV2).toMatchObject({
        id: task.id,
        textOutput: PROPORTIONAL_TEXT_OUTPUT,
        constitution: CONSTITUTION_V2_TEXT,
      });
      expect(task.conversationV2?.promptVersion).not.toBe(task.promptVersion);
    }
  });

  it('bolhas viram a lista de mensagens, sem bolha vazia', () => {
    expect(BUBBLES_TEXT_OUTPUT.decode('  Oi!\n---\n\n---\nBora amanhã?  ')).toEqual({
      messages: ['Oi!', 'Bora amanhã?'],
    });
  });

  it('a observação do registro alimentar vai em texto e vira o comentário', () => {
    expect(foodLogAckTask.conversationV2).toMatchObject({
      id: foodLogAckTask.id,
      textOutput: COMMENT_TEXT_OUTPUT,
      constitution: CONSTITUTION_V2_TEXT,
    });
    expect(COMMENT_TEXT_OUTPUT.decode('  Boa escolha de proteína.  ')).toEqual({
      comment: 'Boa escolha de proteína.',
    });
  });

  it('na v2 do registro alimentar, fala insegura bloqueia e o resto vira ressalva', async () => {
    const v2 = foodLogAckTask.conversationV2?.validators ?? [];
    const ctx = { state: {}, methodology: {} };
    const input = foodLogAckTask.input.parse(FOOD_ACK_INPUT);
    const run = async (comment: string) =>
      (await Promise.all(v2.map((v) => v(input, { comment }, ctx)))).flat();

    expect((await run('Sem tratamento especial, boa escolha.')).filter(isBlocking)).toEqual([]);
    expect((await run('Tome ibuprofeno depois do almoço.')).filter(isBlocking)).toHaveLength(1);
  });
});
