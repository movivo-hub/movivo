import { daysBetween } from '../../../core/time/student-clock';

const WEEK_DAYS = 7;
export const WEEKS_READ = 3;

export interface RunDone {
  date: string;
  km: number;
}

export function currentWeeklyKm(
  runs: readonly RunDone[],
  declaredKm: number | null,
  today: string,
): number | null {
  const recent = runs
    .map(({ date, km }) => ({ km, weeksAgo: Math.floor(daysBetween(date, today) / WEEK_DAYS) }))
    .filter(({ weeksAgo }) => weeksAgo >= 0 && weeksAgo < WEEKS_READ);
  if (recent.length === 0) return declaredKm;
  const weeks = new Set(recent.map(({ weeksAgo }) => weeksAgo));
  const total = recent.reduce((sum, { km }) => sum + km, 0);
  const weekly = Math.round((total * 10) / (Math.max(...weeks) + 1)) / 10;
  return weeks.size === WEEKS_READ ? weekly : Math.max(weekly, declaredKm ?? 0);
}
