import { describe, expect, it } from 'vitest';

import { PENDING_FLOW, PendingFlows } from './pending-flows';

function setup(stored: Record<string, unknown>, mealOpen = false) {
  return new PendingFlows(
    {
      get: async (key: string) => (key in stored ? JSON.stringify(stored[key]) : null),
    } as never,
    { forUser: (_user: string, _scope: string, flow: string) => flow } as never,
    { hasOpenQuestion: async () => mealOpen } as never,
  );
}

describe('pendências da conversa', () => {
  it('descreve cada pergunta em aberto em uma frase', async () => {
    const pending = await setup(
      {
        [PENDING_FLOW.swap]: { fromName: 'Supino reto', toName: 'Flexão' },
        [PENDING_FLOW.availability]: { availableWeekdays: ['MON', 'WED'] },
        [PENDING_FLOW.openWorkout]: { title: 'Treino A' },
        [PENDING_FLOW.scheduleClarify]: { intent: 'SESSION_MOVE' },
      },
      true,
    ).describe('u1');
    expect(pending).toHaveLength(5);
    expect(pending[0]).toContain('Supino reto por Flexão');
    expect(pending[1]).toContain('segunda e quarta');
    expect(pending[2]).toContain('Treino A');
  });

  it('treino aberto sem título e nada mais em aberto', async () => {
    expect(await setup({ [PENDING_FLOW.openWorkout]: { title: null } }).describe('u1')).toEqual([
      expect.stringContaining('treino de hoje'),
    ]);
    expect(await setup({}).describe('u1')).toEqual([]);
  });
});
