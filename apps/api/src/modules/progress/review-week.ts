import { addDays, mondayOf } from '../planning/calc/week-planner';

export function reviewWeekStart(today: string): string {
  const isSunday = new Date(`${today}T12:00:00Z`).getUTCDay() === 0;
  return isSunday ? mondayOf(today) : addDays(mondayOf(today), -7);
}
