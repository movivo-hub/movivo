import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { dailyCheckIns, studentDayDigests } from '../../core/database/schema';
import { DayDigestService } from './day-digest.service';

describe('resumo do dia para a equipe', () => {
  it('guarda as horas de sono que ele respondeu no check-in', async () => {
    const { db, written } = fakeTransaction([
      [dailyCheckIns, [{ sleep: 2, sleepMinutes: 330, stress: 2 }]],
    ]);
    const service = new DayDigestService(db, { between: async () => [] } as never);
    await service.build('aluno', '2026-12-22', { isToday: true });
    expect(written(studentDayDigests)[0]?.values).toMatchObject({
      onDate: '2026-12-22',
      digest: { sleepHours: 5.5 },
    });
  });
});
