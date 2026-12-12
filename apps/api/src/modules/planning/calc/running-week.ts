import type { RunningPhase, RunningSessionKind } from '@movivo/shared';

export type RunningRole = 'QUALITY' | 'LONG' | 'EASY' | 'SUPPORT';

export const RUNNING_ROLE_LABELS: Readonly<Record<RunningRole, string>> = {
  QUALITY: 'qualidade (ritmo, intervalado, subidas, fartlek)',
  LONG: 'longão',
  EASY: 'corrida leve de base',
  SUPPORT: 'apoio (regenerativo ou leve com técnica e strides)',
};

export const QUALITY_KINDS: readonly RunningSessionKind[] = [
  'TEMPO',
  'THRESHOLD',
  'INTERVALS',
  'HILLS',
  'FARTLEK',
  'TEST',
  'RACE',
];

export type RunningGoalKind = 'RACE' | 'PERFORMANCE' | 'FITNESS';

export interface RunningWeekInput {
  sessions: number;
  goal: RunningGoalKind;
  phase: RunningPhase;
  level: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED';
  qualityMax: number | null;
  starter: boolean;
  longRunMinSessions: number;
}

export function isStarter(currentWeeklyKm: number, level: RunningWeekInput['level']): boolean {
  return currentWeeklyKm <= 3 && level === 'BEGINNER';
}

export function runningWeekRoles(input: RunningWeekInput): RunningRole[] {
  const { sessions, goal, phase, level, starter, longRunMinSessions } = input;
  if (sessions <= 0) return [];
  const longRunFits = sessions >= longRunMinSessions;
  if (starter) {
    return Array.from({ length: sessions }, (_, i) =>
      longRunFits && i === sessions - 1 ? 'LONG' : 'EASY',
    );
  }

  const performance = goal === 'RACE' || goal === 'PERFORMANCE';
  let quality = 1;
  if (sessions >= 4 && performance && level !== 'BEGINNER' && ['BUILD', 'PEAK'].includes(phase)) {
    quality = 2;
  }
  if (input.qualityMax !== null) quality = Math.min(quality, input.qualityMax);
  quality = Math.min(quality, sessions);

  const hasLong = longRunFits && sessions - quality >= 1;
  const roles: RunningRole[] = [
    ...Array<RunningRole>(quality).fill('QUALITY'),
    ...(hasLong ? (['LONG'] as const) : []),
  ];
  while (roles.length < sessions) roles.push('EASY');
  if (sessions >= 5) roles[roles.length - 1] = 'SUPPORT';
  return roles;
}

export interface RoleCounts {
  quality: number;
  long: number;
}

export function requiredRoleCounts(roles: readonly RunningRole[]): RoleCounts {
  return {
    quality: roles.filter((r) => r === 'QUALITY').length,
    long: roles.filter((r) => r === 'LONG').length,
  };
}

export function roleOfKind(kind: RunningSessionKind): 'QUALITY' | 'LONG' | 'OTHER' {
  if (QUALITY_KINDS.includes(kind)) return 'QUALITY';
  if (kind === 'LONG') return 'LONG';
  return 'OTHER';
}
