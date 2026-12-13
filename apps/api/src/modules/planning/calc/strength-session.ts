import type { PlanSession, StrengthExercise } from '@movivo/shared';

import type { strengthRules } from './params';

export const MAJOR_GROUPS = [
  'peito',
  'costas',
  'ombro',
  'quadríceps',
  'posterior de coxa',
  'glúteo',
];
export const MIN_OPTIONS_TO_REQUIRE = 3;
export const WARMUP_MINUTES = 5;
export const SECONDS_UNDER_TENSION_PER_SET = 45;
export const SESSION_TIME_TOLERANCE = 1.1;
export const ESTIMATE_FLOOR = 0.7;
export const MAX_SETS_PER_EXERCISE = 12;
export const DEFAULT_REST_MIN = { compound: 90, isolation: 60 };

export type RestKind = 'COMPOUND' | 'ISOLATION' | 'CORE';
type StrengthRules = ReturnType<typeof strengthRules>;

export interface ExerciseProfile {
  id: string;
  pattern: string;
  muscleGroups: readonly string[];
}

type SessionExercise = Pick<
  StrengthExercise,
  'exerciseId' | 'sets' | 'restSeconds' | 'durationSeconds'
>;

export function restKindOf(candidate: Pick<ExerciseProfile, 'pattern'> | undefined): RestKind {
  if (candidate?.pattern === 'ISOLATION') return 'ISOLATION';
  if (candidate?.pattern === 'CORE') return 'CORE';
  return 'COMPOUND';
}

export function setSeconds(exercise: SessionExercise): number {
  return (exercise.durationSeconds ?? SECONDS_UNDER_TENSION_PER_SET) + exercise.restSeconds;
}

export function sessionMinutes(exercises: readonly SessionExercise[]): number {
  const seconds = exercises.reduce((sum, e) => sum + e.sets * setSeconds(e), 0);
  return WARMUP_MINUTES + seconds / 60;
}

export function viableGroupOf(candidates: readonly ExerciseProfile[]): (group: string) => boolean {
  const optionsPerGroup = new Map<string, number>();
  for (const c of candidates) {
    const group = c.muscleGroups[0];
    if (group) optionsPerGroup.set(group, (optionsPerGroup.get(group) ?? 0) + 1);
  }
  return (group) => (optionsPerGroup.get(group) ?? 0) >= MIN_OPTIONS_TO_REQUIRE;
}

export function weeklySetsByGroup(
  sessions: readonly PlanSession[],
  candidates: readonly ExerciseProfile[],
): Map<string, number> {
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const weekly = new Map<string, number>();
  for (const session of sessions) {
    if (session.content.modality !== 'STRENGTH') continue;
    for (const exercise of session.content.exercises) {
      const primary = byId.get(exercise.exerciseId)?.muscleGroups[0];
      if (primary) {
        weekly.set(primary, (weekly.get(primary) ?? 0) + exercise.sets * session.weeklyFrequency);
      }
    }
  }
  return weekly;
}

export function emphasisTarget(
  emphasis: readonly string[],
  candidates: readonly ExerciseProfile[],
  weekly: ReadonlyMap<string, number>,
  ceiling: number,
): number | null {
  const viable = viableGroupOf(candidates);
  const others = MAJOR_GROUPS.filter((group) => !emphasis.includes(group) && viable(group));
  if (others.length === 0) return null;
  const average = others.reduce((sum, group) => sum + (weekly.get(group) ?? 0), 0) / others.length;
  return Math.min(Math.ceil(average), ceiling);
}

const REST_KIND_LABEL: Record<RestKind, string> = {
  COMPOUND: 'multiarticular',
  ISOLATION: 'isolado',
  CORE: 'core',
};

export function restRangeFor(
  rules: StrengthRules,
  kind: RestKind,
): { min: number; max: number; label: string } | null {
  const own = rules.restByKind[kind];
  const range = own ?? (kind === 'CORE' ? rules.restByKind['ISOLATION'] : undefined);
  if (!range) return null;
  const label = kind === 'CORE' && !own ? 'core (descansa como isolado)' : REST_KIND_LABEL[kind];
  return {
    min: range.min,
    max: Math.max(range.max, rules.restByKind['STRENGTH_MAIN']?.max ?? range.max),
    label,
  };
}

export function minimumRestFor(rules: StrengthRules, kind: RestKind): number {
  const fallback = kind === 'COMPOUND' ? DEFAULT_REST_MIN.compound : DEFAULT_REST_MIN.isolation;
  return restRangeFor(rules, kind)?.min ?? fallback;
}
