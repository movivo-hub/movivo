import type { ObservationKind, ObservationPhase } from '../../core/database/schema';

export interface ObservationView {
  date: string;
  kind: ObservationKind;
  score: number | null;
  valueNum: number | null;
  phase: ObservationPhase;
  source: 'CHAT' | 'CHECK_IN' | 'SESSION';
  note: string | null;
  recordedAt: string;
}

export const SCALE_KINDS = {
  SLEEP: 'sleep',
  ENERGY: 'energy',
  SORENESS: 'soreness',
  MOOD: 'mood',
  STRESS: 'stress',
} as const satisfies Partial<Record<ObservationKind, string>>;
export type ScaleField = (typeof SCALE_KINDS)[keyof typeof SCALE_KINDS];

export interface DayScales {
  energy: number | null;
  sleep: number | null;
  soreness: number | null;
  mood: number | null;
  stress: number | null;
}

const HIGH_STRESS = 4;
const GOOD_SCORE = 4;

export function isStressed(
  day: Pick<DayScales, 'energy' | 'sleep' | 'stress'> & { mood?: number | null },
): boolean {
  if (day.stress === null || day.stress < HIGH_STRESS) return false;
  const others = [day.energy, day.sleep, day.mood].filter((score) => typeof score === 'number');
  return others.length === 0 || others.some((score) => score < GOOD_SCORE);
}

export function sleepHoursOf(minutes: number | null | undefined): number | null {
  return minutes ? Math.round((minutes / 60) * 10) / 10 : null;
}

export function sleepScoreOfHours(hours: number): number {
  if (hours < 5) return 1;
  if (hours < 6) return 2;
  if (hours < 7) return 3;
  if (hours < 8) return 4;
  return 5;
}

export function scoreOf(o: Pick<ObservationView, 'kind' | 'score' | 'valueNum'>): number | null {
  if (o.score !== null) return o.score;
  if (o.kind === 'SLEEP' && o.valueNum !== null) return sleepScoreOfHours(o.valueNum);
  return null;
}

const worseOf = (field: ScaleField, a: number | null, b: number | null): number | null => {
  if (a === null) return b;
  if (b === null) return a;
  return field === 'stress' ? Math.max(a, b) : Math.min(a, b);
};

export function mergeObservationScales(
  base: DayScales,
  observations: readonly ObservationView[],
): DayScales {
  const merged: DayScales = { ...base };
  for (const o of observations) {
    const score = scoreOf(o);
    if (score === null) continue;
    const field = SCALE_KINDS[o.kind as keyof typeof SCALE_KINDS];
    if (!field) continue;
    merged[field] = worseOf(field, merged[field], score);
  }
  return merged;
}

export function summarizeObservations(observations: readonly ObservationView[]): {
  kinds: ObservationKind[];
  sleepHours: number | null;
  illness: boolean;
  travel: boolean;
  alcohol: boolean;
} {
  const hours = observations.find((o) => o.kind === 'SLEEP' && o.valueNum !== null)?.valueNum;
  return {
    kinds: [...new Set(observations.map((o) => o.kind))],
    sleepHours: hours ?? null,
    illness: observations.some((o) => o.kind === 'ILLNESS'),
    travel: observations.some((o) => o.kind === 'TRAVEL'),
    alcohol: observations.some((o) => o.kind === 'ALCOHOL'),
  };
}
