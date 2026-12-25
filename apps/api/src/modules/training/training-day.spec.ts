import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { scheduledSessions, sessionExecutions } from '../../core/database/schema';
import { trainingDatesOf } from './training-day';

describe('dia de treino', () => {
  it('é o que tem treino marcado ou treino feito, uma vez cada', async () => {
    const { tx } = fakeTransaction([
      [scheduledSessions, [{ date: '2026-12-21' }, { date: '2026-12-23' }]],
      [sessionExecutions, [{ date: '2026-12-22' }, { date: '2026-12-23' }]],
    ]);
    const dates = await trainingDatesOf(tx, 'aluno', '2026-12-21', '2026-12-27');
    expect([...dates].sort()).toEqual(['2026-12-21', '2026-12-22', '2026-12-23']);
  });

  it('sem treino marcado nem feito, é dia de descanso', async () => {
    const { tx } = fakeTransaction();
    expect((await trainingDatesOf(tx, 'aluno', '2026-12-21')).size).toBe(0);
  });
});
