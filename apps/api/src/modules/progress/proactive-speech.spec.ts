import { describe, expect, it } from 'vitest';

import {
  PROACTIVE_MAX_BUBBLES,
  PROPORTIONAL_OPENING,
  PROPORTIONAL_SPEECH_RULE,
} from '../planning/tasks/speech-safety';
import { cycleWrapUpTask } from '../reassessment/reassessment-tasks';
import { specialistTalkTask } from './daily-specialists-tasks';
import { loggingGapMessageTask } from './meal-routine-tasks';
import { missedSessionMessageTask } from './missed-session-tasks';
import { nutritionTalkTask } from './nutrition-follow-up-tasks';
import { painGuidanceTask } from './pain-tasks';
import { commitmentNudgeTask, reengagementMessageTask } from './reengagement-tasks';
import { trainingTalkTask } from './training-follow-up-tasks';
import { NO_REPEAT_RULE, workoutFeedbackTask } from './workout-feedback-tasks';

const PROACTIVE = [
  specialistTalkTask,
  loggingGapMessageTask,
  missedSessionMessageTask,
  nutritionTalkTask,
  painGuidanceTask,
  commitmentNudgeTask,
  reengagementMessageTask,
  trainingTalkTask,
  workoutFeedbackTask,
  cycleWrapUpTask,
];

describe('mensagens proativas com tamanho proporcional na v2', () => {
  it.each(PROACTIVE.map((task) => [task.id, task] as const))(
    '%s: o legado mantém a contagem fixa e a v2 escreve do tamanho do assunto',
    (_id, task) => {
      expect(task.id.startsWith('communication.')).toBe(true);
      expect(task.instructions).toMatch(/^Escreva \d a \d mensagens curtas de WhatsApp/);
      const v2 = task.conversationV2;
      expect(v2?.instructions.startsWith(PROPORTIONAL_OPENING)).toBe(true);
      expect(v2?.instructions).toContain(PROPORTIONAL_SPEECH_RULE);
      expect(v2?.textOutput).toBeDefined();
      const bubbles = Array.from({ length: PROACTIVE_MAX_BUBBLES }, () => 'a'.repeat(600));
      expect(v2?.output.safeParse({ messages: bubbles }).success).toBe(true);
    },
  );

  it('o retorno do treino na v2 lê a conversa para não repetir o que já foi dito', () => {
    const v2 = workoutFeedbackTask.conversationV2;
    expect(workoutFeedbackTask.state).not.toContain('conversation');
    expect(v2?.state).toEqual([...workoutFeedbackTask.state, 'conversation']);
    expect(v2?.instructions).toContain(NO_REPEAT_RULE);
  });
});
