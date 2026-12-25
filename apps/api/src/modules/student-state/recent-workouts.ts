import {
  pacePerKm,
  type EnduranceMetrics,
  type PainReport,
  type SessionAdjustment,
  type SessionContent,
  type StrengthExercise,
} from '@movivo/shared';

import { weekdayOf } from '../../core/time/student-clock';
import { sessionKm } from '../planning/calc/session-energy';
import { adjustedSession } from '../training/session-adjustment';
import { sessionDetails } from './session-details';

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
  metrics: EnduranceMetrics | null;
  content: SessionContent | null;
  adjustment: SessionAdjustment | null;
}

function measured(metrics: EnduranceMetrics) {
  const { distanceMeters, avgPaceSecondsPerKm: pace, avgHeartRate, maxHeartRate } = metrics;
  return {
    ...(distanceMeters ? { distanceKm: Math.round(distanceMeters / 10) / 100 } : {}),
    ...(pace ? { pace: pacePerKm(pace) } : {}),
    ...(avgHeartRate ? { avgHeartRate } : {}),
    ...(maxHeartRate ? { maxHeartRate } : {}),
  };
}

function plannedKm({ status, content, adjustment }: WorkoutRow): number {
  if (status !== 'COMPLETED' || !content) return 0;
  return sessionKm(adjustedSession({ content, minutes: 0, load: 0 }, adjustment).content);
}

export function recentWorkout(row: WorkoutRow) {
  const { session, feedback, metrics, content: _content, adjustment: _adjustment, ...kept } = row;
  const planned = metrics?.distanceMeters ? 0 : plannedKm(row);
  return {
    ...kept,
    session: session ?? OWN_WORKOUT,
    ...(metrics ? { numbers: measured(metrics) } : {}),
    ...(planned > 0 ? { plannedKm: planned } : {}),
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
  content: SessionContent | null;
  minutes: number | null;
  adjustment: SessionAdjustment | null;
}

function doseOf({ name, sets, reps, durationSeconds }: StrengthExercise): string {
  return `${name}: ${sets} x ${reps ? `${reps.min}-${reps.max}` : `${durationSeconds} s`}`;
}

function thatDay({ content, minutes, adjustment }: AgendaRow) {
  if (!content || !adjustment) return {};
  const session = adjustedSession({ content, minutes: minutes ?? 0, load: 0 }, adjustment);
  return {
    thatDay: {
      minutes: session.minutes,
      ...(adjustment.recovery ? { lightWeek: true } : {}),
      details:
        session.content.modality === 'STRENGTH'
          ? session.content.exercises.map(doseOf)
          : sessionDetails(session.content),
    },
  };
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
      .map((row) => ({
        scheduledOn: row.scheduledOn,
        weekday: row.weekday,
        slot: row.slot,
        status: row.status,
        modality: row.modality,
        session: row.session,
        ...thatDay(row),
      })),
  };
}
