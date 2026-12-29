import { describe, expect, it } from 'vitest';

import type { SessionContent } from '@movivo/shared';

import { agendaOf, recentWorkout } from './recent-workouts';

const WORKOUT = {
  performedOn: '2026-12-22',
  session: 'Força A',
  modality: 'STRENGTH',
  status: 'COMPLETED',
  rpe: 7,
  durationMinutes: 50,
  load: 350,
  painReports: [],
  loggedLate: false,
  feedback: null,
  metrics: null,
  content: null,
  adjustment: null,
};
const slot = (scheduledOn: string, status: string, opened: string | null = null) => ({
  scheduledOn,
  slot: 'ANY',
  status,
  modality: 'STRENGTH',
  session: 'Força A',
  opened,
  content: null,
  minutes: null,
  adjustment: null,
});
const LIFT: SessionContent = {
  modality: 'STRENGTH',
  focus: 'Corpo todo',
  exercises: [
    {
      exerciseId: 'supino',
      name: 'Supino',
      sets: 4,
      reps: { min: 8, max: 12 },
      loadStrategy: 'RIR',
      rir: 2,
      restSeconds: 90,
    },
    {
      exerciseId: 'prancha',
      name: 'Prancha',
      sets: 3,
      durationSeconds: 40,
      loadStrategy: 'BODYWEIGHT',
      restSeconds: 60,
    },
  ],
};
const RUN: SessionContent = {
  modality: 'RUNNING',
  kind: 'EASY',
  terrain: 'ANY',
  segments: [{ type: 'STEADY', distanceMeters: 4_000, target: { by: 'ZONE', zone: 'Z2' } }],
};

describe('treinos recentes para quem acompanha', () => {
  it('traz o nome do treino e o que o aluno contou', () => {
    expect(recentWorkout({ ...WORKOUT, feedback: 'a'.repeat(300) })).toMatchObject({
      session: 'Força A',
      said: 'a'.repeat(160),
    });
    expect(recentWorkout(WORKOUT)).not.toHaveProperty('said');
  });

  it('a corrida leva os números medidos, com o ritmo por extenso', () => {
    const metrics = {
      distanceMeters: 5_020,
      movingSeconds: 1_694,
      avgPaceSecondsPerKm: 337,
      avgHeartRate: 152,
      maxHeartRate: 171,
    };
    const ran = recentWorkout({ ...WORKOUT, modality: 'RUNNING', metrics, content: RUN });
    expect(ran).toMatchObject({
      numbers: { distanceKm: 5.02, pace: '5:37/km', avgHeartRate: 152, maxHeartRate: 171 },
    });
    expect(ran).not.toHaveProperty('plannedKm');
    expect(ran).not.toHaveProperty('metrics');
    expect(ran).not.toHaveProperty('content');
    expect(recentWorkout({ ...WORKOUT, metrics: { distanceMeters: 3_000 } })).toMatchObject({
      numbers: { distanceKm: 3 },
    });
  });

  it('corrida feita sem distância medida leva a distância prevista naquele dia', () => {
    const row = { ...WORKOUT, modality: 'RUNNING', content: RUN };
    expect(recentWorkout(row)).toMatchObject({ plannedKm: 4 });
    expect(recentWorkout({ ...row, adjustment: { progress: { factor: 1.1 } } })).toMatchObject({
      plannedKm: 4.4,
    });
    expect(recentWorkout({ ...row, metrics: { avgHeartRate: 150 } })).toMatchObject({
      numbers: { avgHeartRate: 150 },
      plannedKm: 4,
    });
    expect(recentWorkout({ ...row, status: 'PARTIAL' })).not.toHaveProperty('plannedKm');
    expect(recentWorkout(WORKOUT)).not.toHaveProperty('plannedKm');
  });

  it('treino fora do plano aparece como feito por conta própria', () => {
    expect(recentWorkout({ ...WORKOUT, session: null }).session).toBe('treino por conta própria');
  });
});

describe('agenda para quem acompanha', () => {
  it('separa o que passou sem registro do que vem pela frente', () => {
    const agenda = agendaOf(
      [
        slot('2026-12-20', 'DONE', 'COMPLETED'),
        slot('2026-12-21', 'MISSED', 'IN_PROGRESS'),
        slot('2026-12-22', 'MISSED'),
        slot('2026-12-23', 'PLANNED'),
      ],
      '2026-12-23',
    );
    expect(agenda.notDoneLast7Days).toEqual([
      {
        scheduledOn: '2026-12-21',
        weekday: 'segunda-feira',
        session: 'Força A',
        modality: 'STRENGTH',
        openedNotFinished: true,
      },
      {
        scheduledOn: '2026-12-22',
        weekday: 'terça-feira',
        session: 'Força A',
        modality: 'STRENGTH',
      },
    ]);
    expect(agenda.next7Days).toEqual([
      {
        scheduledOn: '2026-12-23',
        weekday: 'quarta-feira',
        slot: 'ANY',
        status: 'PLANNED',
        modality: 'STRENGTH',
        session: 'Força A',
      },
    ]);
  });

  it('sessão ajustada naquela data vai com o treino exato do dia', () => {
    const planned = slot('2026-12-23', 'PLANNED');
    const { next7Days } = agendaOf(
      [
        {
          ...planned,
          content: LIFT,
          minutes: 50,
          adjustment: {
            shorten: { targetMinutes: 30, factor: 0.6 },
            recovery: { minRir: 4 },
          },
        },
        { ...planned, content: RUN, adjustment: { progress: { factor: 1.1 } } },
        { ...planned, content: LIFT, minutes: 50 },
      ],
      '2026-12-23',
    );
    const [light, run, plain] = next7Days;
    expect(light).toMatchObject({
      thatDay: {
        minutes: 30,
        lightWeek: true,
        details: ['Supino: 2 x 8-12', 'Prancha: 2 x 40 s'],
      },
    });
    expect(run).toMatchObject({ thatDay: { minutes: 0 } });
    expect(JSON.stringify(run)).toContain('4,4 km');
    expect(JSON.stringify(run)).not.toContain('lightWeek');
    expect(plain).not.toHaveProperty('thatDay');
  });
});
