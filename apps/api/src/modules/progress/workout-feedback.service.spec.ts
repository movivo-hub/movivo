import { describe, expect, it, vi } from 'vitest';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import {
  dailyCheckIns,
  executionMetrics,
  executionSets,
  scheduledSessions,
  sessionExecutions,
} from '../../core/database/schema';
import type { WorkoutReviewInput } from './workout-feedback-tasks';
import { WorkoutFeedbackService } from './workout-feedback.service';

const USER = '11111111-1111-4111-8111-111111111111';
const NOW = new Date('2026-12-22T22:00:00Z');
const EXECUTION = {
  id: 'execucao',
  userId: USER,
  scheduledSessionId: 'agenda',
  performedOn: '2026-12-22',
  modality: 'STRENGTH',
  status: 'PARTIAL',
  rpe: 7,
  durationMinutes: 30,
  load: 210,
  enjoyment: 4,
  feedback: null,
  painReports: [],
};
const exercise = (exerciseId: string) => ({
  exerciseId,
  name: exerciseId,
  sets: 4,
  reps: { min: 8, max: 12 },
  rir: 2,
  loadStrategy: 'RIR',
});
const SESSION = {
  title: 'Força A',
  content: {
    modality: 'STRENGTH',
    exercises: ['agachamento', 'remada', 'panturrilha'].map(exercise),
  },
  minutes: 60,
  load: 360,
  adjustment: null as object | null,
};
const SHORTENED = {
  ...SESSION,
  adjustment: { shorten: { targetMinutes: 30, factor: 0.5 } },
};
const SETS = [1, 2, 3].map((setNumber) => ({
  exerciseId: 'agachamento',
  setNumber,
  reps: 10,
  loadKg: 20,
  durationSeconds: null,
  rir: 2,
  completed: true,
}));

function setup(answers: Parameters<typeof fakeTransaction>[0]) {
  const { db } = fakeTransaction(answers);
  const reviewed: WorkoutReviewInput[] = [];
  const runner = {
    run: vi.fn(async (_task: unknown, input: WorkoutReviewInput) => {
      if (reviewed.length > 0) return { output: { messages: ['Bom treino!'] } };
      reviewed.push(input);
      return { output: { verdict: 'AS_PLANNED' } };
    }),
  };
  const messenger = { send: vi.fn(async () => undefined) };
  const service = new WorkoutFeedbackService(
    db,
    runner as never,
    { read: async () => ({ slices: { identity: { timezone: 'America/Sao_Paulo' } } }) } as never,
    {} as never,
    { loadUser: async () => ({ firstName: 'Ana' }) } as never,
    messenger as never,
    { capture: async () => true, view: async () => null } as never,
    { set: async () => 'OK', del: async () => 1 } as never,
    { forUser: (...parts: string[]) => parts.join(':') } as never,
    { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, messenger, reviewed };
}

describe('leitura do treino feito', () => {
  it('treino encurtado pela equipe é comparado com o que ela deixou', async () => {
    const { service, messenger, reviewed } = setup([
      [sessionExecutions, [EXECUTION]],
      [scheduledSessions, [SHORTENED]],
      [executionSets, SETS, []],
      [
        dailyCheckIns,
        [{ energy: 3, sleep: 2, soreness: 3, mood: 3, stress: 2, sleepMinutes: 330 }],
      ],
    ]);
    expect(await service.handle(USER, 'execucao', NOW)).toEqual({
      status: 'SENT',
      verdict: 'AS_PLANNED',
    });
    expect(reviewed[0]?.planned).toEqual({
      minutes: 30,
      load: 180,
      kind: null,
      shortenedByTeam: true,
    });
    expect(reviewed[0]?.checkIn).toMatchObject({ sleep: 2, sleepHours: 5.5 });
    expect(reviewed[0]?.strength?.exercises.map(({ name }) => name)).not.toContain('panturrilha');
    expect(messenger.send).toHaveBeenCalledWith(USER, ['Bom treino!'], 'workout_execucao');
  });

  it('treino fora do plano é lido pelas séries que ele registrou', async () => {
    const { service, reviewed } = setup([
      [sessionExecutions, [{ ...EXECUTION, scheduledSessionId: null }]],
      [executionSets, SETS, []],
    ]);
    await service.handle(USER, 'execucao', NOW);
    expect(reviewed[0]?.planned).toEqual({
      minutes: null,
      load: null,
      kind: null,
      shortenedByTeam: false,
    });
    expect(reviewed[0]?.checkIn).toBeNull();
    expect(reviewed[0]?.strength?.exercises).toHaveLength(1);
  });

  it('corrida é lida pelos números, com o tipo do treino previsto', async () => {
    const { service, reviewed } = setup([
      [sessionExecutions, [{ ...EXECUTION, modality: 'RUNNING' }], []],
      [
        scheduledSessions,
        [{ ...SESSION, content: { modality: 'RUNNING', kind: 'EASY', segments: [] } }],
      ],
      [executionMetrics, [{ metrics: { distanceKm: 5, movingSeconds: 1_800 } }]],
    ]);
    await service.handle(USER, 'execucao', NOW);
    expect(reviewed[0]?.planned).toMatchObject({ kind: 'EASY', shortenedByTeam: false });
    expect(reviewed[0]?.endurance).not.toBeNull();
  });

  it('treino sem nenhuma série feita não vira comentário', async () => {
    const { service, messenger } = setup([
      [sessionExecutions, [EXECUTION]],
      [scheduledSessions, [SESSION]],
      [executionSets, []],
    ]);
    expect(await service.handle(USER, 'execucao', NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_DATA',
    });
    expect(messenger.send).not.toHaveBeenCalled();
  });
});
