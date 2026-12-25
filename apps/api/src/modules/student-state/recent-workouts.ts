import type { PainReport } from '@movivo/shared';

import { weekdayOf } from '../../core/time/student-clock';

const SAID_CHARS = 160;
const OWN_WORKOUT = 'treino por conta própria';

interface WorkoutRow {
  performedOn: string;
  session: string | null;
  modality: string;
  status: string;
  rpe: number | null;
  durationMinutes: number | null;
  load: number | null;
  painReports: PainReport[];
  loggedLate: boolean;
  feedback: string | null;
}

export function recentWorkout({ session, feedback, ...row }: WorkoutRow) {
  return {
    ...row,
    session: session ?? OWN_WORKOUT,
    ...(feedback ? { said: feedback.slice(0, SAID_CHARS) } : {}),
  };
}

interface AgendaRow {
  scheduledOn: string;
  slot: string;
  status: string;
  modality: string | null;
  session: string | null;
  opened: string | null;
}

const NOT_DONE = ['PLANNED', 'MISSED', 'SKIPPED'];

export function agendaOf(rows: readonly AgendaRow[], today: string) {
  const dated = rows.map((row) => ({ ...row, weekday: weekdayOf(row.scheduledOn) }));
  return {
    notDoneLast7Days: dated
      .filter((row) => row.scheduledOn < today && NOT_DONE.includes(row.status))
      .map(({ scheduledOn, weekday, session, modality, opened }) => ({
        scheduledOn,
        weekday,
        session,
        modality,
        ...(opened === 'IN_PROGRESS' ? { openedNotFinished: true } : {}),
      })),
    next7Days: dated
      .filter((row) => row.scheduledOn >= today)
      .map(({ opened: _opened, ...row }) => row),
  };
}
