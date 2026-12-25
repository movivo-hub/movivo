import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  foodLogs,
  nutritionPlans,
  scheduledSessions,
  sessionExecutions,
} from '../../core/database/schema';
import type { NutritionFollowUpInput } from './nutrition-follow-up-tasks';
import { NutritionFollowUpService } from './nutrition-follow-up.service';

const NOW = new Date('2026-12-27T22:30:00Z');
const day = (energyKcal: number) => ({
  energyKcal: { min: energyKcal - 100, max: energyKcal + 100 },
  proteinG: 120,
  carbsG: 200,
  fatG: 60,
  fiberG: 30,
});
const PLAN = {
  structure: { trainingDay: day(2_200), restDay: day(1_900), meals: [{ slot: 'LUNCH' }] },
};
const meals = (date: string, energyKcal: number) =>
  ['BREAKFAST', 'LUNCH', 'DINNER'].map((meal) => ({
    date,
    meal,
    totals: { energyKcal: energyKcal / 3, proteinG: 40, fiberG: 10 },
  }));

describe('semana da nutrição', () => {
  it('dia de treino marcado ou feito é comparado com a meta de treino', async () => {
    const { db } = fakeTransaction([
      [nutritionPlans, [PLAN]],
      [
        foodLogs,
        [
          ...meals('2026-12-22', 2_200),
          ...meals('2026-12-23', 2_200),
          ...meals('2026-12-24', 1_900),
        ],
      ],
      [scheduledSessions, [{ date: '2026-12-22' }]],
      [sessionExecutions, [{ date: '2026-12-23' }], []],
    ]);
    const inputs: NutritionFollowUpInput[] = [];
    const runner = {
      run: vi.fn(async (_task: unknown, input: NutritionFollowUpInput) => {
        inputs.push(input);
        return {
          output:
            inputs.length === 1
              ? { status: 'ON_TRACK', adjustment: { kind: 'NONE' }, commitmentReview: [] }
              : { messages: ['Boa semana!'] },
          modelRunIds: [],
        };
      }),
    };
    const messenger = { send: vi.fn(async () => undefined) };
    const service = new NutritionFollowUpService(
      db,
      runner as never,
      { read: async () => ({ slices: { identity: { timezone: 'America/Sao_Paulo' } } }) } as never,
      {} as never,
      {} as never,
      {} as never,
      {} as never,
      {
        openForReview: async () => [],
        applyReview: async () => undefined,
        record: async () => undefined,
      } as never,
      { loadUser: async () => ({ firstName: 'Ana' }) } as never,
      messenger as never,
      { set: async () => 'OK', del: async () => 1, exists: async () => 0 } as never,
      { forUser: (...parts: string[]) => parts.join(':') } as never,
      { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as never,
    );
    expect(await service.handle('aluno', NOW)).toMatchObject({ status: 'SENT' });
    expect(inputs[0]?.week).toMatchObject({ fullDays: 3, energyRatio: 1, proteinRatio: 1 });
    expect(messenger.send).toHaveBeenCalled();
  });
});
