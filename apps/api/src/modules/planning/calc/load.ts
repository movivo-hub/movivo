import type { PlanSession } from '@movivo/shared';

import { EXERCISE_BY_ID } from '../../catalog/exercises/exercise-catalog';

export const INTENSE_RPE = 7;

export function srpe(rpe: number, minutes: number): number {
  return Math.round(rpe * minutes);
}

export function sessionLoad(session: Pick<PlanSession, 'estimatedRpe' | 'estimatedMinutes'>) {
  return srpe(session.estimatedRpe, session.estimatedMinutes);
}

export function weeklyLoad(sessions: readonly PlanSession[]): number {
  return sessions.reduce((sum, s) => sum + sessionLoad(s) * s.weeklyFrequency, 0);
}

export function isIntense(session: Pick<PlanSession, 'estimatedRpe' | 'content'>): boolean {
  if (session.content.modality === 'RUNNING') {
    const kind = session.content.kind;
    if (['TEMPO', 'THRESHOLD', 'INTERVALS', 'HILLS', 'RACE', 'TEST'].includes(kind)) return true;
  }
  if (session.content.modality === 'HYROX') {
    if (['SIMULATION', 'COMPROMISED_RUNNING'].includes(session.content.kind)) return true;
  }
  return session.estimatedRpe >= INTENSE_RPE;
}

export const LOWER_GROUPS: readonly string[] = ['quadríceps', 'glúteo', 'posterior de coxa'];
export const LOADED_LOWER_MIN_SETS = 4;
export const HEAVY_LOWER_MIN_SETS = 6;
const HEAVY_LOWER_MIN_RPE = 6;

type MuscleLookup = ReadonlyMap<string, { muscleGroups: readonly string[] }>;

function lowerSetsOf(
  session: Pick<PlanSession, 'content'>,
  catalog: MuscleLookup,
): Map<string, number> | null {
  if (session.content.modality !== 'STRENGTH') return new Map();
  const sets = new Map<string, number>();
  let known = 0;
  for (const exercise of session.content.exercises) {
    const primary = catalog.get(exercise.exerciseId)?.muscleGroups[0];
    if (primary === undefined) continue;
    known += 1;
    if (LOWER_GROUPS.includes(primary)) sets.set(primary, (sets.get(primary) ?? 0) + exercise.sets);
  }
  return known === 0 ? null : sets;
}

function focusLooksLower(focus: string): boolean {
  const text = focus.toLowerCase().replace(/(delt[oó]ide|ombro)s?\s+posteriore?s?/g, '');
  return /(inferior|perna|quadr|posterior de coxa|posteriores|glút|gluteo|agach|lower|leg)/.test(
    text,
  );
}

export function loadedLowerGroups(
  session: Pick<PlanSession, 'content' | 'estimatedRpe'>,
  catalog: MuscleLookup = EXERCISE_BY_ID,
): string[] | null {
  if (session.content.modality !== 'STRENGTH') return [];
  if (session.estimatedRpe < HEAVY_LOWER_MIN_RPE) return [];
  const sets = lowerSetsOf(session, catalog);
  if (sets === null) return null;
  return [...sets.entries()].filter(([, n]) => n >= LOADED_LOWER_MIN_SETS).map(([g]) => g);
}

export function isHeavyLower(
  session: Pick<PlanSession, 'content' | 'estimatedRpe'>,
  catalog: MuscleLookup = EXERCISE_BY_ID,
): boolean {
  if (session.content.modality !== 'STRENGTH') return false;
  if (session.estimatedRpe < HEAVY_LOWER_MIN_RPE) return false;
  const sets = lowerSetsOf(session, catalog);
  if (sets === null) return focusLooksLower(session.content.focus);
  const total = [...sets.values()].reduce((sum, n) => sum + n, 0);
  return (
    total >= HEAVY_LOWER_MIN_SETS || [...sets.values()].some((n) => n >= LOADED_LOWER_MIN_SETS)
  );
}
