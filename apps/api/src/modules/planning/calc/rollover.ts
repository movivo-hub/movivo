import type { PlanPhase, PlanSession, PlanWeek, SessionAdjustment } from '@movivo/shared';

import type { RecoveryDose } from './params';
import { addDays, mondayOf } from './week-planner';

export const HORIZON_WEEKS = 2;
export const DELOAD_FACTOR = 0.7;

const MS_WEEK = 7 * 86_400_000;

export const firstWeekOf = (startsOn: string) => mondayOf(addDays(startsOn, 3));

export function weekIndexOf(startsOn: string, weekStart: string): number {
  const first = Date.parse(`${firstWeekOf(startsOn)}T00:00:00Z`);
  const elapsed = Date.parse(`${weekStart}T00:00:00Z`) - first;
  return Math.max(0, Math.round(elapsed / MS_WEEK));
}

function spotOf(
  phases: readonly PlanPhase[],
  weekIndex: number,
): { phase: PlanPhase; closing: boolean } | null {
  let left = weekIndex;
  for (const phase of phases) {
    if (left < phase.weeks) return { phase, closing: left === phase.weeks - 1 };
    left -= phase.weeks;
  }
  return null;
}

export function phaseOfWeek(
  phases: readonly PlanPhase[],
  weekIndex: number,
): PlanPhase | undefined {
  return spotOf(phases, weekIndex)?.phase;
}

export function isDeloadWeek(phases: readonly PlanPhase[], weekIndex: number): boolean {
  const spot = spotOf(phases, weekIndex);
  if (!spot) return false;
  return spot.phase.mesocycle === 'DELOAD' || (spot.phase.endsWithDeload && spot.closing);
}

export function planWeekOf(
  plan: { startsOn: string; phases: readonly PlanPhase[] },
  weekStart: string,
): PlanWeek | null {
  const weekIndex = weekIndexOf(plan.startsOn, weekStart);
  const phase = phaseOfWeek(plan.phases, weekIndex);
  if (!phase) return null;
  return {
    week: weekIndex + 1,
    weeks: plan.phases.reduce((total, each) => total + each.weeks, 0),
    name: phase.name,
    focus: plan.phases.length > 1 ? phase.focus : null,
    light: isDeloadWeek(plan.phases, weekIndex),
  };
}

type WeekSession = Pick<PlanSession, 'content' | 'estimatedMinutes'>;

function recoveryAdjustment(
  { content, estimatedMinutes }: WeekSession,
  dose: RecoveryDose,
): SessionAdjustment | undefined {
  if (content.modality === 'EXTERNAL_SPORT') return undefined;
  const strength = content.modality === 'STRENGTH';
  const factor = strength ? dose.setsFactor : DELOAD_FACTOR;
  return {
    shorten: {
      targetMinutes: Math.min(240, Math.max(10, Math.round(estimatedMinutes * factor))),
      factor,
    },
    ...(strength ? { recovery: { minRir: dose.minRir } } : {}),
  };
}

export function weekAdjustment(
  session: WeekSession,
  phases: readonly PlanPhase[],
  weekIndex: number,
  dose: RecoveryDose,
): SessionAdjustment | undefined {
  if (!isDeloadWeek(phases, weekIndex)) return runningProgressionAdjustment(session, weekIndex);
  const alreadyLight = phases[0]?.mesocycle === 'DELOAD';
  return alreadyLight ? undefined : recoveryAdjustment(session, dose);
}

export const RUNNING_WEEKLY_PROGRESS = 0.05;
export const RUNNING_PROGRESS_CAP = 1.2;
export const RUNNING_LONG_PROGRESS_CAP = 1.1;

export function runningProgressionAdjustment(
  session: Pick<PlanSession, 'content'>,
  weekIndex: number,
): SessionAdjustment | undefined {
  const content = session.content;
  if (weekIndex <= 0 || content.modality !== 'RUNNING' || !content.workoutType) return undefined;
  const cap = content.kind === 'LONG' ? RUNNING_LONG_PROGRESS_CAP : RUNNING_PROGRESS_CAP;
  const factor = Math.min(cap, 1 + RUNNING_WEEKLY_PROGRESS * weekIndex);
  return factor > 1 ? { progress: { factor: Math.round(factor * 100) / 100 } } : undefined;
}

export function horizonWeeks(today: string): string[] {
  const monday = mondayOf(today);
  return Array.from({ length: HORIZON_WEEKS }, (_, i) => addDays(monday, i * 7));
}
