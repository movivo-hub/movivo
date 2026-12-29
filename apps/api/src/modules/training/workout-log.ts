import { sessionLoad, type EnduranceMetrics, type SessionModality } from '@movivo/shared';

import type { PlannedSession } from './session-adjustment';

export interface WorkoutReport {
  performedOn: string;
  plannedOn: string | null;
  modality: SessionModality;
  partial: boolean;
  minutes: number | null;
  rpe: number | null;
  said: string;
  metrics: EnduranceMetrics | null;
  printed?: boolean;
}

export interface LoggedWorkout {
  title: string | null;
  performedOn: string;
  partial: boolean;
  minutes: number | null;
  rpe: number | null;
  metrics: EnduranceMetrics | null;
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
  metrics: EnduranceMetrics | null;
  minutes: number | null;
}

interface PlannedRow {
  modality: string;
  status: string;
  execution: { status: string } | null;
}

const TOLD_IN_CHAT = 'WHATSAPP_TEXT';
const PRINTED_IN_CHAT = 'WHATSAPP_SCREENSHOT';
export const CHAT_SOURCES: readonly string[] = [TOLD_IN_CHAT, PRINTED_IN_CHAT];
const PACE = { min: 100, max: 1_800 };
const SAME_DISTANCE_MARGIN = 0.1;
export const FINISHED: readonly string[] = ['COMPLETED', 'PARTIAL'];

export const chatSource = ({ printed }: Pick<WorkoutReport, 'printed'>) =>
  printed ? PRINTED_IN_CHAT : TOLD_IN_CHAT;

export const cameFromChat = (source: string): boolean => CHAT_SOURCES.includes(source);

function paceOf({ distanceMeters, movingSeconds }: EnduranceMetrics): number | undefined {
  const pace =
    distanceMeters && movingSeconds && Math.round(movingSeconds / (distanceMeters / 1_000));
  return pace && pace >= PACE.min && pace <= PACE.max ? pace : undefined;
}

export function trainedMetrics(
  saved: EnduranceMetrics | null,
  { modality, metrics: told, minutes }: Pick<WorkoutReport, 'modality' | 'metrics' | 'minutes'>,
): EnduranceMetrics | null {
  if (!told && (!saved || minutes === null)) return saved;
  const { avgPaceSecondsPerKm: savedPace, ...numbers } = { ...saved, ...told };
  const movingSeconds = told?.movingSeconds ?? (minutes === null ? null : minutes * 60);
  const done = { ...numbers, ...(movingSeconds === null ? {} : { movingSeconds }) };
  const pace =
    modality === 'RUNNING' ? (told?.avgPaceSecondsPerKm ?? paceOf(done) ?? savedPace) : undefined;
  return { ...done, ...(pace === undefined ? {} : { avgPaceSecondsPerKm: pace }) };
}

export function isAnotherWorkout(
  saved: EnduranceMetrics | null,
  { printed, metrics }: Pick<WorkoutReport, 'printed' | 'metrics'>,
): boolean {
  const before = saved?.distanceMeters;
  const now = metrics?.distanceMeters;
  if (!printed || !before || !now) return false;
  return Math.abs(before - now) > SAME_DISTANCE_MARGIN * Math.max(before, now);
}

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
  { setsDone, metrics }: WorkEvidence,
  planned: Pick<PlannedSession, 'content'> | null,
): 'COMPLETED' | 'PARTIAL' {
  if (metrics || planned?.content.modality !== 'STRENGTH') return 'COMPLETED';
  const setsPlanned = planned.content.exercises.reduce((total, { sets }) => total + sets, 0);
  return setsDone < setsPlanned ? 'PARTIAL' : 'COMPLETED';
}
