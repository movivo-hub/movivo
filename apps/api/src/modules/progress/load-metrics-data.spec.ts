import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { dailyCheckIns, scheduledSessions, sessionExecutions } from '../../core/database/schema';
import { collectLoadInputs } from './load-metrics-data';

const RUN = { modality: 'RUNNING', kind: 'EASY', segments: [] };

describe('dados de carga', () => {
  it('o previsto é o do treino como ele ficou depois do ajuste da equipe', async () => {
    const { tx } = fakeTransaction([
      [
        sessionExecutions,
        [
          { date: '2026-12-21', load: 200 },
          { date: '2026-12-22', load: null },
        ],
        [{ date: '2026-12-01' }],
      ],
      [
        scheduledSessions,
        [
          { date: '2026-12-21', content: RUN, minutes: 60, load: 300, adjustment: null },
          {
            date: '2026-12-22',
            content: RUN,
            minutes: 60,
            load: 300,
            adjustment: { shorten: { targetMinutes: 30, factor: 0.5 } },
          },
        ],
      ],
      [dailyCheckIns, [{ date: '2026-12-22', energy: 3, sleep: 2, stress: 2, sleepMinutes: 330 }]],
    ]);
    const inputs = await collectLoadInputs(tx, 'aluno', '2026-12-22');
    expect(inputs.executions).toEqual([
      { date: '2026-12-21', load: 200 },
      { date: '2026-12-22', load: 0 },
    ]);
    expect(inputs.planned).toEqual([
      { date: '2026-12-21', load: 300 },
      { date: '2026-12-22', load: 150 },
    ]);
    expect(inputs.checkIns).toEqual([
      { date: '2026-12-22', energy: 3, sleep: 2, stress: 2, sleepMinutes: 330 },
    ]);
    expect(inputs.firstTrainingDay).toBe('2026-12-01');
  });
});
