import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  bodyMeasurements,
  dailyCheckIns,
  sessionExecutions,
  trainingPlans,
} from '../../core/database/schema';
import { collectCycle, measurementsOf } from './cycle-data';
import { cycleReviewInputSchema } from './reassessment-tasks';

const USER = 'e3f9286c-7372-4f53-8b25-401b2d161c14';
const measure = (kind: string, value: number, measuredOn: string) => ({ kind, value, measuredOn });

describe('medidas do ciclo', () => {
  it('compara a última medida antes do ciclo com a mais recente, não a primeira da história', () => {
    const rows = [
      measure('WEIGHT', 80, '2026-08-01'),
      measure('WEIGHT', 78, '2026-10-01'),
      measure('WEIGHT', 76, '2026-11-01'),
    ];
    expect(measurementsOf(rows, '2026-10-05')).toEqual([
      { kind: 'WEIGHT', start: 78, startedOn: '2026-10-01', now: 76, nowOn: '2026-11-01' },
    ]);
  });

  it('medida única fica só como começo, sem fingir que há uma de agora', () => {
    const rows = [measure('ARM', 35, '2026-08-01'), measure('WAIST', 90, '2026-10-20')];
    expect(measurementsOf(rows, '2026-10-05')).toEqual([
      { kind: 'ARM', start: 35, startedOn: '2026-08-01', now: null, nowOn: null },
      { kind: 'WAIST', start: 90, startedOn: '2026-10-20', now: null, nowOn: null },
    ]);
  });
});

describe('collectCycle', () => {
  const phase = { name: 'Base', focus: 'Técnica', weeks: 4, endsWithDeload: true };

  it('junta semanas, medidas, check-ins e dores do ciclo no formato da análise', async () => {
    const { tx } = fakeTransaction([
      [trainingPlans, [{ startsOn: '2026-12-12', structure: { phases: [phase] } }]],
      [bodyMeasurements, [measure('WEIGHT', 80, '2026-12-12')], []],
      [
        dailyCheckIns,
        [
          { energy: 3, sleep: 4, stress: null, mood: 5 },
          { energy: 4, sleep: null, stress: null, mood: 5 },
        ],
        [],
      ],
      [
        sessionExecutions,
        [
          { painReports: [{ region: 'Joelho direito', intensity: 3 }] },
          { painReports: [{ region: 'joelho', intensity: 5 }] },
          { painReports: [{ region: 'Panturrilha', intensity: 2 }] },
        ],
        [],
      ],
    ]);

    const cycle = await collectCycle(tx, USER, {
      trainingPlanId: 't1',
      cycleEndedOn: '2027-01-10',
    });

    expect(cycle.cycle).toEqual({
      startsOn: '2026-12-12',
      endedOn: '2027-01-10',
      weeks: 4,
      phases: [{ name: 'Base', focus: 'Técnica', endsWithDeload: true, mesocycle: undefined }],
    });
    expect(cycle.weeks).toHaveLength(4);
    expect(cycle.checkIns).toEqual({
      answeredDays: 2,
      avgEnergy: 3.5,
      avgSleep: 4,
      avgStress: null,
      avgMood: 5,
    });
    expect(cycle.pain).toEqual([
      { region: 'KNEE', reports: 2, maxIntensity: 5 },
      { region: 'panturrilha', reports: 1, maxIntensity: 2 },
    ]);
    expect(
      cycleReviewInputSchema.safeParse({ ...cycle, answers: null, photos: null }).success,
    ).toBe(true);
  });

  it('ciclo só de alimentação usa o prazo da dieta e não inventa fases', async () => {
    const { cycle, weeks } = await collectCycle(fakeTransaction().tx, USER, {
      trainingPlanId: null,
      cycleEndedOn: '2027-01-10',
    });
    expect(cycle).toEqual({ startsOn: '2026-10-19', endedOn: '2027-01-10', weeks: 12, phases: [] });
    expect(weeks).toHaveLength(12);
  });
});
