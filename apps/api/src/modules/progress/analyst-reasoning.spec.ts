import { describe, expect, it } from 'vitest';

import { ANALYST_REASONING_V2, habitsTask, recoveryTask } from './analyst-tasks';
import { enduranceReviewTask, strengthReviewTask } from './workout-feedback-tasks';

const ANALYSTS = [recoveryTask, habitsTask, strengthReviewTask, enduranceReviewTask];

describe('analistas do acompanhamento com raciocínio na v2', () => {
  it.each(ANALYSTS.map((task) => [task.id, task] as const))(
    '%s: o legado segue sem raciocínio e a v2 pensa um pouco',
    (_id, task) => {
      expect(task.tier).toBe('STANDARD');
      expect(task.reasoningEffort).toBeUndefined();
      const v2 = task.conversationV2;
      expect(v2?.reasoningEffort).toBe(ANALYST_REASONING_V2);
      expect(v2?.instructions).toBe(task.instructions);
      expect(v2?.state).toEqual(task.state);
      expect(v2?.promptVersion).not.toBe(task.promptVersion);
    },
  );

  it('o raciocínio da v2 é baixo', () => {
    expect(ANALYST_REASONING_V2).toBe('low');
  });
});
