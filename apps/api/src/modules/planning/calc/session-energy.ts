import type {
  PlanSession,
  RunningSegment,
  SessionContent,
  TrainingPlanStructure,
} from '@movivo/shared';

export const NON_TRAINING_ACTIVITY = 1.3;
const RUNNING_KCAL_PER_KG_KM = 1;
const WEEK_DAYS = 7;

export type TrainingWeek = Pick<TrainingPlanStructure, 'sessions' | 'combinations'>;

const restsBetweenEfforts = (content: SessionContent): boolean =>
  content.modality === 'STRENGTH' ||
  (content.modality === 'EXTERNAL_SPORT' && content.sport === 'YOGA_PILATES');

function kcalPerHour({ content, estimatedRpe }: PlanSession, weightKg: number): number {
  const met = restsBetweenEfforts(content) ? 1 + 0.5 * estimatedRpe : 3 + 0.8 * estimatedRpe;
  return Math.max(0, met - NON_TRAINING_ACTIVITY) * weightKg;
}

function kmOf(segment: RunningSegment): number | null {
  const repeat = segment.repeat ?? 1;
  if (segment.distanceMeters !== undefined) return (segment.distanceMeters * repeat) / 1_000;
  const pace =
    segment.paceReference?.secondsPerKm ??
    (segment.target.by === 'PACE' ? segment.target.secondsPerKm : null);
  return pace && ((segment.durationSeconds ?? 0) * repeat * 2) / (pace.min + pace.max);
}

export function sessionKm(content: SessionContent): number {
  if (content.modality !== 'RUNNING') return 0;
  const km = content.segments.reduce((sum, segment) => sum + (kmOf(segment) ?? 0), 0);
  return Math.round(km * 100) / 100;
}

export function sessionKcal(session: PlanSession, weightKg: number): number {
  const hourly = kcalPerHour(session, weightKg);
  if (session.content.modality !== 'RUNNING') return (hourly * session.estimatedMinutes) / 60;
  return session.content.segments.reduce((sum, segment) => {
    const km = kmOf(segment);
    const seconds = (segment.durationSeconds ?? 0) * (segment.repeat ?? 1);
    return (
      sum + (km === null ? (hourly * seconds) / 3_600 : km * weightKg * RUNNING_KCAL_PER_KG_KM)
    );
  }, 0);
}

export function trainingDaysOf({ sessions, combinations = [] }: TrainingWeek): number {
  const fixedDays = new Set(sessions.flatMap((session) => session.weekdays ?? []));
  const loose = new Map(
    sessions.map((s) => [s.key, s.weeklyFrequency - (s.weekdays?.length ?? 0)]),
  );
  const together = combinations
    .filter(({ keys }) => keys.some((key) => (loose.get(key) ?? 0) > 0))
    .reduce((sum, { weeklyFrequency }) => sum + weeklyFrequency, 0);
  const looseDays = [...loose.values()].reduce((sum, times) => sum + times, 0) - together;
  return Math.min(WEEK_DAYS, fixedDays.size + Math.max(0, looseDays));
}

export function trainingDayExtraKcal(week: TrainingWeek, weightKg: number): number {
  const days = trainingDaysOf(week);
  if (days === 0) return 0;
  const weekly = week.sessions.reduce(
    (sum, session) => sum + session.weeklyFrequency * sessionKcal(session, weightKg),
    0,
  );
  return Math.round(weekly / days);
}
