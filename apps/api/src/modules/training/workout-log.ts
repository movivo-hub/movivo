import { sessionLoad, type SessionModality } from '@movivo/shared';

import type { PlannedSession } from './session-adjustment';

export interface WorkoutReport {
  performedOn: string;
  plannedOn: string | null;
  modality: SessionModality;
  partial: boolean;
  minutes: number | null;
  rpe: number | null;
  said: string;
}

export interface LoggedWorkout {
  title: string | null;
  performedOn: string;
  partial: boolean;
  minutes: number | null;
  rpe: number | null;
  known: boolean;
  moved: { title: string; to: string } | null;
  stillPlanned: string | null;
}

export interface Effort {
  rpe: number | null;
  minutes: number | null;
}

export interface WorkEvidence {
  setsDone: number;
  hasMetrics: boolean;
  minutes: number | null;
}

interface PlannedRow {
  modality: string;
  status: string;
  execution: { status: string } | null;
}

export const TOLD_IN_CHAT = 'WHATSAPP_TEXT';
export const FINISHED: readonly string[] = ['COMPLETED', 'PARTIAL'];

export function isOpen(row: Pick<PlannedRow, 'execution'>): boolean {
  return !row.execution || !FINISHED.includes(row.execution.status);
}

export function pickPlanned<T extends PlannedRow>(
  rows: readonly T[],
  modality: SessionModality,
): T | null {
  const same = rows.filter((row) => row.modality === modality);
  const open = same.filter(isOpen);
  return open.find((row) => row.status !== 'SKIPPED') ?? open[0] ?? same[0] ?? null;
}

export function displacedBy<T extends PlannedRow & { id: string }>(
  rows: readonly T[],
  doneId: string,
): T | null {
  const waiting = rows.filter(
    (row) => row.id !== doneId && ['PLANNED', 'MISSED'].includes(row.status) && isOpen(row),
  );
  return waiting.length === 1 ? (waiting[0] ?? null) : null;
}

export function trainedLoad(
  { rpe, minutes }: Effort,
  planned: Pick<PlannedSession, 'minutes' | 'load'> | null,
  partial: boolean,
): number | null {
  if (rpe !== null && minutes !== null) return sessionLoad(rpe, minutes);
  if (!planned || planned.minutes <= 0 || (partial && minutes === null)) return null;
  return sessionLoad(rpe ?? planned.load / planned.minutes, minutes ?? planned.minutes);
}

export function forgottenStatus(
  { setsDone, hasMetrics }: WorkEvidence,
  planned: Pick<PlannedSession, 'content'> | null,
): 'COMPLETED' | 'PARTIAL' {
  if (hasMetrics || planned?.content.modality !== 'STRENGTH') return 'COMPLETED';
  const setsPlanned = planned.content.exercises.reduce((total, { sets }) => total + sets, 0);
  return setsDone < setsPlanned ? 'PARTIAL' : 'COMPLETED';
}
