import { describe, expect, it } from 'vitest';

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
};
const slot = (scheduledOn: string, status: string, opened: string | null = null) => ({
  scheduledOn,
  slot: 'ANY',
  status,
  modality: 'STRENGTH',
  session: 'Força A',
  opened,
});

describe('treinos recentes para quem acompanha', () => {
  it('traz o nome do treino e o que o aluno contou', () => {
    expect(recentWorkout({ ...WORKOUT, feedback: 'a'.repeat(300) })).toMatchObject({
      session: 'Força A',
      said: 'a'.repeat(160),
    });
    expect(recentWorkout(WORKOUT)).not.toHaveProperty('said');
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
});
