import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { nutritionPlans, trainingPlans } from '../../core/database/schema';
import { currentCycleOf } from './current-cycle';
import { nutritionLastDay } from './cycle-end';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const TRAINING = { id: 't1', startsOn: '2026-12-12', structure: { phases: [{ weeks: 4 }] } };
const NUTRITION = { id: 'n1', startsOn: '2026-12-12' };

const cycleWith = (training: object[], nutrition: object[]) =>
  currentCycleOf(
    fakeTransaction([
      [trainingPlans, training],
      [nutritionPlans, nutrition],
    ]).tx,
    USER,
  );

describe('currentCycleOf', () => {
  it('com treino ativo, o ciclo termina com as fases do treino', async () => {
    await expect(cycleWith([TRAINING], [NUTRITION])).resolves.toEqual({
      trainingPlanId: 't1',
      nutritionPlanId: 'n1',
      lastDay: '2027-01-10',
    });
    await expect(cycleWith([TRAINING], [])).resolves.toMatchObject({ nutritionPlanId: null });
  });

  it('só com alimentação segue o prazo dela, e sem plano não há ciclo', async () => {
    await expect(cycleWith([], [NUTRITION])).resolves.toEqual({
      trainingPlanId: null,
      nutritionPlanId: 'n1',
      lastDay: nutritionLastDay('2026-12-12'),
    });
    await expect(cycleWith([], [])).resolves.toBeNull();
  });
});
