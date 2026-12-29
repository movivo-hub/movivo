import { describe, expect, it } from 'vitest';

import type { DeclaredGoal } from '@movivo/shared';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { studentGoals } from '../../core/database/schema';
import { applyRaceToGoal } from './race-goal';

describe('prova desmarcada', () => {
  it('sai do objetivo do aluno numa versão nova', async () => {
    const declared = {
      primary: 'RACE_PREPARATION',
      secondary: ['HEALTH'],
      targetEvent: { kind: 'RUNNING_RACE', name: 'Meia da cidade', date: '2027-05-02' },
    } as unknown as DeclaredGoal;
    const { tx, writes } = fakeTransaction([[studentGoals, [{ id: 'g1', version: 1, declared }]]]);
    expect(await applyRaceToGoal(tx, 'aluno', null, null, '2026-12-29')).toBe(true);
    expect(writes[1]?.values).toMatchObject({
      version: 2,
      startedOn: '2026-12-29',
      declared: { primary: 'RUNNING_PERFORMANCE', secondary: ['HEALTH'] },
    });
    expect(writes[1]?.values.declared).not.toHaveProperty('targetEvent');
  });
});
