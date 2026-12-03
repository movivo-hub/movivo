import type { PlanPhase, PlanSession, SessionAdjustment } from '@movivo/shared';

import { addDays, mondayOf } from './week-planner';

export const HORIZON_WEEKS = 2;
export const DELOAD_FACTOR = 0.7;

const MS_WEEK = 7 * 86_400_000;

export function weekIndexOf(startsOn: string, weekStart: string): number {
  const first = Date.parse(`${mondayOf(startsOn)}T00:00:00Z`);
  const week = Date.parse(`${weekStart}T00:00:00Z`);
  return Math.max(0, Math.round((week - first) / MS_WEEK));
}

export function isDeloadWeek(phases: readonly PlanPhase[], weekIndex: number): boolean {
  let cursor = weekIndex;
  for (const phase of phases) {
    if (cursor < phase.weeks) return phase.endsWithDeload && cursor === phase.weeks - 1;
    cursor -= phase.weeks;
  }
  return false;
}

export function deloadAdjustment(estimatedMinutes: number): SessionAdjustment {
  return {
    shorten: {
      targetMinutes: Math.min(240, Math.max(10, Math.round(estimatedMinutes * DELOAD_FACTOR))),
      factor: DELOAD_FACTOR,
    },
  };
}

export const RUNNING_WEEKLY_PROGRESS = 0.05;
export const RUNNING_PROGRESS_CAP = 1.2;
export const RUNNING_LONG_PROGRESS_CAP = 1.1;

export function runningProgressionAdjustment(
  session: Pick<PlanSession, 'content'>,
  weekIndex: number,
  deload: boolean,
): SessionAdjustment | undefined {
  const content = session.content;
  if (deload || weekIndex <= 0 || content.modality !== 'RUNNING' || !content.workoutType) {
    return undefined;
  }
  const cap = content.kind === 'LONG' ? RUNNING_LONG_PROGRESS_CAP : RUNNING_PROGRESS_CAP;
  const factor = Math.min(cap, 1 + RUNNING_WEEKLY_PROGRESS * weekIndex);
  return factor > 1 ? { progress: { factor: Math.round(factor * 100) / 100 } } : undefined;
}

export function horizonWeeks(today: string): string[] {
  const monday = mondayOf(today);
  return Array.from({ length: HORIZON_WEEKS }, (_, i) => addDays(monday, i * 7));
}
