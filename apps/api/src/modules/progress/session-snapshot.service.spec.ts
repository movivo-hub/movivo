import { describe, expect, it } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  dailyCheckIns,
  executionMetrics,
  executionSets,
  scheduledSessions,
  sessionExecutions,
  sessionSnapshots,
} from '../../core/database/schema';
import { SessionSnapshotService } from './session-snapshot.service';

const USER = '11111111-1111-4111-8111-111111111111';
const EXECUTION = {
  id: 'execucao',
  userId: USER,
  scheduledSessionId: 'agenda',
  performedOn: '2026-12-22',
  modality: 'STRENGTH',
  status: 'COMPLETED',
  rpe: 7,
  durationMinutes: 40,
};
const exercise = (exerciseId: string) => ({ exerciseId, role: 'MAIN', sets: 3 });
const SESSION = {
  title: 'Força A',
  content: {
    modality: 'STRENGTH',
    exercises: [exercise('agachamento'), exercise('panturrilha')],
  },
  adjustment: null,
};
const set = (setNumber: number) => ({ reps: 10, loadKg: 20, rir: 2, completed: true, setNumber });

function setup(answers: Parameters<typeof fakeTransaction>[0], reports: unknown[] = []) {
  const fake = fakeTransaction(answers);
  const service = new SessionSnapshotService(fake.db, {
    between: async () => reports,
  } as never);
  return { ...fake, service };
}

describe('retrato do treino', () => {
  it('compara com o treino que a equipe encurtou, não com o original', async () => {
    const shortened = {
      ...SESSION,
      adjustment: { shorten: { targetMinutes: 30, factor: 0.5 } },
    };
    const { service, written } = setup([
      [sessionExecutions, [EXECUTION]],
      [scheduledSessions, [shortened]],
      [executionSets, [set(1), set(2), set(3)]],
      [dailyCheckIns, [{ sleep: 2, sleepMinutes: 330, stress: 2 }]],
    ]);
    expect(await service.capture(USER, 'execucao')).toBe(true);
    const saved = written(sessionSnapshots)[0]?.values as {
      performance: { setsDone: number; setsPlanned: number };
      readiness: { sleepHours: number };
    };
    expect(saved.performance.setsDone).toBe(3);
    expect(saved.performance.setsPlanned).toBeLessThan(6);
    expect(saved.readiness.sleepHours).toBe(5.5);
  });

  it('treino só contado, sem séries nem números, não vira retrato', async () => {
    const { service, writes } = setup([
      [sessionExecutions, [{ ...EXECUTION, rpe: null, durationMinutes: null }]],
      [scheduledSessions, [SESSION]],
    ]);
    expect(await service.capture(USER, 'execucao')).toBe(false);
    expect(writes).toHaveLength(0);
  });

  it('corrida por conta própria entra pelos números, com o sono que ele contou', async () => {
    const { service, written } = setup(
      [
        [sessionExecutions, [{ ...EXECUTION, scheduledSessionId: null, modality: 'RUNNING' }]],
        [executionMetrics, [{ metrics: { distanceKm: 5, movingSeconds: 1_800 } }]],
      ],
      [{ kind: 'SLEEP', valueNum: 6, phase: 'BEFORE' }],
    );
    expect(await service.capture(USER, 'execucao')).toBe(true);
    expect(written(sessionSnapshots)[0]?.values).toMatchObject({
      modality: 'RUNNING',
      readiness: { sleepHours: 6, reportedBefore: true },
    });
  });

  it('treino não encerrado não vira retrato', async () => {
    const { service } = setup([[sessionExecutions, [{ ...EXECUTION, status: 'IN_PROGRESS' }]]]);
    expect(await service.capture(USER, 'execucao')).toBe(false);
  });
});
