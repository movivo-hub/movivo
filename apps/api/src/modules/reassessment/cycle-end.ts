import { firstWeekOf } from '../planning/calc/rollover';
import { addDays } from '../planning/calc/week-planner';

export const NUTRITION_CYCLE_WEEKS = 12;
export const REASSESSMENT_GRACE_DAYS = 14;

export function lastDayOfCycle(startsOn: string, phaseWeeks: readonly number[]): string {
  const weeks = phaseWeeks.reduce((total, w) => total + w, 0);
  return addDays(firstWeekOf(startsOn), Math.max(weeks, 1) * 7 - 1);
}

export function nutritionLastDay(startsOn: string): string {
  return lastDayOfCycle(startsOn, [NUTRITION_CYCLE_WEEKS]);
}

export function reassessmentDue(today: string, lastDay: string): boolean {
  return today >= lastDay && today <= addDays(lastDay, REASSESSMENT_GRACE_DAYS);
}
