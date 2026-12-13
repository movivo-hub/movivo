import { addDays, mondayOf } from '../planning/calc/week-planner';

export type FollowUpScope = 'DAILY' | 'TRAINING_DAY' | 'MISSED_SESSION' | 'WEEKLY';

export const TRAINING_START_PREFERENCE = {
  domain: 'SCHEDULE',
  key: 'training_start_date',
} as const;

export interface PublishedPlan {
  domain: 'TRAINING' | 'NUTRITION';
  publishedAt: Date | null;
}

export interface FollowUpFacts {
  deliveredOn: string | null;
  declaredStart: string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function localDateOf(at: Date, timezone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(at);
  } catch {
    return at.toISOString().slice(0, 10);
  }
}

export function protocolDeliveredAt(plans: readonly PublishedPlan[]): Date | null {
  let delivered: number | null = null;
  for (const domain of new Set(plans.map((plan) => plan.domain))) {
    const published = plans.flatMap((plan) =>
      plan.domain === domain && plan.publishedAt ? [plan.publishedAt.getTime()] : [],
    );
    if (published.length === 0) return null;
    delivered = Math.max(delivered ?? 0, Math.min(...published));
  }
  return delivered === null ? null : new Date(delivered);
}

export function declaredStartOf(value: unknown): string | null {
  return typeof value === 'string' && ISO_DATE.test(value) ? value : null;
}

export function followUpStartsOn(facts: FollowUpFacts): string | null {
  return facts.deliveredOn ? addDays(facts.deliveredOn, 1) : null;
}

export function trainingStartsOn(facts: FollowUpFacts): string | null {
  const start = followUpStartsOn(facts);
  if (!start) return null;
  return facts.declaredStart && facts.declaredStart > start ? facts.declaredStart : start;
}

export function followUpAllowed(
  facts: FollowUpFacts,
  scope: FollowUpScope,
  today: string,
): boolean {
  const start = scope === 'DAILY' ? followUpStartsOn(facts) : trainingStartsOn(facts);
  if (!start) return false;
  switch (scope) {
    case 'MISSED_SESSION':
      return addDays(today, -1) >= start;
    case 'WEEKLY':
      return mondayOf(today) >= start;
    default:
      return today >= start;
  }
}
