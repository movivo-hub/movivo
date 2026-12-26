import { describe, expect, it } from 'vitest';

import type { DeclaredGoal } from '@movivo/shared';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { studentGoals } from '../../core/database/schema';
import { changePrimaryGoal, goalWithPrimary, replaceDeclaredGoal } from './declared-goal';

const declared: DeclaredGoal = {
  primary: 'HYPERTROPHY',
  secondary: ['FAT_LOSS', 'HEALTH'],
  emphasis: 'AESTHETICS',
};
const race: DeclaredGoal = {
  primary: 'RACE_PREPARATION',
  secondary: ['HYPERTROPHY', 'HEALTH', 'STRENGTH'],
  emphasis: 'PERFORMANCE',
  targetEvent: { kind: 'RUNNING_RACE', name: '10 km da cidade', date: '2027-03-07' },
};
const TODAY = '2026-12-25';

describe('objetivo declarado', () => {
  it('o novo vira o principal e sai dos secundários; o antigo não fica', () => {
    expect(goalWithPrimary(declared, 'FAT_LOSS')).toEqual({
      ...declared,
      primary: 'FAT_LOSS',
      secondary: ['HEALTH'],
    });
  });

  it('com prova marcada, preparar a prova continua entre os objetivos', () => {
    expect(goalWithPrimary(race, 'FAT_LOSS')).toMatchObject({
      primary: 'FAT_LOSS',
      secondary: ['RACE_PREPARATION', 'HYPERTROPHY', 'HEALTH'],
      targetEvent: race.targetEvent,
    });
  });

  it('a troca encerra a versão atual e abre outra, para o histórico não se perder', async () => {
    const { tx, writes } = fakeTransaction([
      [studentGoals, [{ id: 'meta-2', version: 2, declared }], [{ version: 4 }]],
    ]);
    expect(await changePrimaryGoal(tx, 'aluno', 'FAT_LOSS', TODAY)).toBe(true);
    expect(writes).toEqual([
      { op: 'update', table: studentGoals, values: { status: 'SUPERSEDED' } },
      {
        op: 'insert',
        table: studentGoals,
        values: {
          userId: 'aluno',
          version: 5,
          declared: { ...declared, primary: 'FAT_LOSS', secondary: ['HEALTH'] },
          startedOn: TODAY,
        },
      },
    ]);
  });

  it('sem versão anterior conhecida, conta a partir da atual', async () => {
    const { tx, writes } = fakeTransaction([
      [studentGoals, [{ id: 'meta-1', version: 1, declared }], []],
    ]);
    await replaceDeclaredGoal(tx, 'aluno', (current) => current, TODAY);
    expect(writes[1]?.values).toMatchObject({ version: 2, declared });
  });

  it('mesmo objetivo ou aluno sem objetivo: nada muda', async () => {
    const same = fakeTransaction([[studentGoals, [{ id: 'meta-1', version: 1, declared }]]]);
    expect(await changePrimaryGoal(same.tx, 'aluno', 'HYPERTROPHY', TODAY)).toBe(false);
    const none = fakeTransaction();
    expect(await changePrimaryGoal(none.tx, 'aluno', 'FAT_LOSS', TODAY)).toBe(false);
    expect([...same.writes, ...none.writes]).toEqual([]);
  });
});
