import { describe, expect, it, vi } from 'vitest';

import { AgentTaskError } from '../../core/agents/agent-runner';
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

const DONE: Parameters<typeof fakeTransaction>[0] = [
  [sessionExecutions, [EXECUTION]],
  [scheduledSessions, [SESSION]],
  [executionSets, SETS, []],
];

function setup(
  answers: Parameters<typeof fakeTransaction>[0],
  written: { request?: string; review?: Error; talk?: Error } = {},
) {
  const { db } = fakeTransaction(answers);
  const reviewed: WorkoutReviewInput[] = [];
  const told: unknown[] = [];
  const runner = {
    run: vi.fn(async (_task: unknown, input: WorkoutReviewInput) => {
      if (reviewed.length > 0) {
        told.push(input);
        if (written.talk) throw written.talk;
        return { output: { messages: ['Bom treino!'] } };
      }
      reviewed.push(input);
      if (written.review) throw written.review;
      return { output: { verdict: 'AS_PLANNED', request: written.request ?? null } };
    }),
  };
  const messenger = { send: vi.fn(async () => undefined) };
  const forms = { comment: vi.fn(async () => undefined) };
  const redis = { set: async () => 'OK', del: vi.fn(async () => 1) };
  const service = new WorkoutFeedbackService(
    db,
    runner as never,
    { read: async () => ({ slices: { identity: { timezone: 'America/Sao_Paulo' } } }) } as never,
    {} as never,
    { loadUser: async () => ({ firstName: 'Ana' }) } as never,
    messenger as never,
    { capture: async () => true, view: async () => null } as never,
    forms as never,
    redis as never,
    { forUser: (...parts: string[]) => parts.join(':') } as never,
    { setContext: vi.fn(), info: vi.fn(), warn: vi.fn() } as never,
  );
  return { service, messenger, reviewed, forms, told, redis };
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
      details: null,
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
      details: null,
      shortenedByTeam: false,
    });
    expect(reviewed[0]?.checkIn).toBeNull();
    expect(reviewed[0]?.strength?.exercises).toHaveLength(1);
  });

  it('corrida é lida pelos números, com o trecho e a zona pedidos, mesmo sem o esforço', async () => {
    const segments = [
      { type: 'STEADY', distanceMeters: 5_000, target: { by: 'ZONE', zone: 'Z2' } },
    ];
    const { service, reviewed } = setup([
      [sessionExecutions, [{ ...EXECUTION, modality: 'RUNNING', rpe: null }], []],
      [
        scheduledSessions,
        [
          {
            ...SESSION,
            content: { modality: 'RUNNING', kind: 'EASY', terrain: 'ANY', segments },
          },
        ],
      ],
      [executionMetrics, [{ metrics: { distanceMeters: 5_000, avgPaceSecondsPerKm: 337 } }]],
    ]);
    await service.handle(USER, 'execucao', NOW);
    expect(reviewed[0]?.planned).toMatchObject({
      kind: 'EASY',
      details: ['Rodagem leve', 'Contínuo: 5 km · zona 2'],
      shortenedByTeam: false,
    });
    expect(reviewed[0]?.endurance).toMatchObject({ avgPace: '5:37/km' });
  });

  it('corrida sem esforço e sem números não vira comentário', async () => {
    const { service, forms } = setup([
      [sessionExecutions, [{ ...EXECUTION, modality: 'RUNNING', rpe: null }]],
      [scheduledSessions, [SESSION]],
    ]);
    expect(await service.handle(USER, 'execucao', NOW)).toMatchObject({ reason: 'NO_DATA' });
    expect(forms.comment).toHaveBeenCalledWith(USER, 'execucao');
  });

  it('pedido escrito no comentário fica fora do retorno e vai para a conversa depois dele', async () => {
    const { service, messenger, forms, told } = setup(DONE, { request: 'Dá pra trocar?' });
    expect(await service.handle(USER, 'execucao', NOW)).toMatchObject({ status: 'SENT' });
    expect(told).toEqual([expect.objectContaining({ review: { verdict: 'AS_PLANNED' } })]);
    expect(forms.comment).toHaveBeenCalledWith(USER, 'execucao', 'Dá pra trocar?');
    expect(messenger.send.mock.invocationCallOrder[0]).toBeLessThan(
      forms.comment.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('sem leitura ou sem texto válido, o que ele escreveu ainda é respondido', async () => {
    const invalid = new AgentTaskError('tarefa', [], []);
    const unread = setup(DONE, { review: invalid });
    expect(await unread.service.handle(USER, 'execucao', NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_VALID_REVIEW',
    });
    expect(unread.forms.comment).toHaveBeenCalledWith(USER, 'execucao');
    expect(unread.redis.del).toHaveBeenCalledOnce();

    const mute = setup(DONE, { talk: invalid, request: 'Dá pra trocar?' });
    expect(await mute.service.handle(USER, 'execucao', NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_VALID_MESSAGE',
    });
    expect(mute.messenger.send).not.toHaveBeenCalled();
    expect(mute.forms.comment).toHaveBeenCalledWith(USER, 'execucao', 'Dá pra trocar?');
  });

  it('falha técnica volta para a fila', async () => {
    const { service, redis, forms } = setup(DONE, { review: new Error('rede') });
    await expect(service.handle(USER, 'execucao', NOW)).rejects.toThrow('rede');
    expect(redis.del).toHaveBeenCalledOnce();
    expect(forms.comment).not.toHaveBeenCalled();
  });

  it('treino sem nenhuma série feita não vira comentário', async () => {
    const { service, messenger, forms } = setup([
      [sessionExecutions, [EXECUTION]],
      [scheduledSessions, [SESSION]],
      [executionSets, []],
    ]);
    expect(await service.handle(USER, 'execucao', NOW)).toEqual({
      status: 'SKIPPED',
      reason: 'NO_DATA',
    });
    expect(messenger.send).not.toHaveBeenCalled();
    expect(forms.comment).toHaveBeenCalledWith(USER, 'execucao');
  });
});
