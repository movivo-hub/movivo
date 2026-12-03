export interface SilenceStep {
  level: 1 | 2 | 3 | 4;
  minDays: number;
  strategies: readonly SilenceStrategy[];
}

export const SILENCE_STRATEGIES = [
  'WARM_CHECK_IN',
  'REMOVE_FRICTION',
  'MINIMUM_VERSION',
  'RESET_GOAL',
  'PERSONAL_TOUCH',
  'OPEN_DOOR',
] as const;
export type SilenceStrategy = (typeof SILENCE_STRATEGIES)[number];

export const SILENCE_STEPS: readonly SilenceStep[] = [
  { level: 1, minDays: 3, strategies: ['WARM_CHECK_IN', 'REMOVE_FRICTION'] },
  { level: 2, minDays: 6, strategies: ['MINIMUM_VERSION', 'REMOVE_FRICTION', 'RESET_GOAL'] },
  { level: 3, minDays: 10, strategies: ['PERSONAL_TOUCH', 'MINIMUM_VERSION', 'RESET_GOAL'] },
  { level: 4, minDays: 21, strategies: ['OPEN_DOOR'] },
];

export const TEAM_ALERT_FROM_LEVEL = 3;

export function reachedLevel(daysSilent: number): 0 | 1 | 2 | 3 | 4 {
  let level: 0 | 1 | 2 | 3 | 4 = 0;
  for (const step of SILENCE_STEPS) if (daysSilent >= step.minDays) level = step.level;
  return level;
}

export interface SilenceOutreach {
  level: number | null;
  sentAt: Date;
}

export function levelToSend(input: {
  daysSilent: number;
  lastSignalAt: Date | null;
  outreaches: readonly SilenceOutreach[];
  now: Date;
}): SilenceStep['level'] | null {
  const reached = reachedLevel(input.daysSilent);
  if (reached === 0) return null;
  const episode = input.outreaches.filter(
    (o) => o.level !== null && (input.lastSignalAt === null || o.sentAt > input.lastSignalAt),
  );
  const highestSent = Math.max(0, ...episode.map((o) => o.level ?? 0));
  if (highestSent >= reached) return null;
  const last = episode.reduce<Date | null>(
    (latest, o) => (latest === null || o.sentAt > latest ? o.sentAt : latest),
    null,
  );
  if (last && input.now.getTime() - last.getTime() < 2 * 86_400_000) return null;
  return Math.min(reached, highestSent + 1) as SilenceStep['level'];
}

export function stepOf(level: SilenceStep['level']): SilenceStep {
  const step = SILENCE_STEPS.find((s) => s.level === level);
  if (!step) throw new Error(`degrau de silêncio desconhecido: ${level}`);
  return step;
}

export function daysBetween(from: string, to: string): number {
  return Math.max(
    0,
    Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000),
  );
}
