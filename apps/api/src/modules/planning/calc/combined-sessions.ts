import type { SessionCombination, SessionPriority } from '@movivo/shared';

import { at } from './util';
import type { WeekOccurrence } from './week-planner';

export interface OccurrenceRef {
  planSessionKey: string;
  occurrence: number;
}

export interface PlacementUnit extends WeekOccurrence {
  members: readonly OccurrenceRef[];
}

const PRIORITY_RANK: Record<SessionPriority, number> = {
  KEY: 3,
  IMPORTANT: 2,
  COMPLEMENTARY: 1,
};

const refOf = (o: WeekOccurrence): OccurrenceRef => ({
  planSessionKey: o.planSessionKey,
  occurrence: o.occurrence,
});

const intenseOutsideStrength = (o: WeekOccurrence) => o.intense && !o.strength;

function lowerGroupsOf(a: WeekOccurrence, b: WeekOccurrence): readonly string[] | null {
  if ([a, b].some((o) => o.heavyLower && !o.lowerGroups)) return null;
  return [...new Set([...(a.lowerGroups ?? []), ...(b.lowerGroups ?? [])])];
}

export function mergeOccurrences(a: WeekOccurrence, b: WeekOccurrence): PlacementUnit {
  return {
    planSessionKey: a.planSessionKey,
    occurrence: a.occurrence,
    priority: PRIORITY_RANK[a.priority] >= PRIORITY_RANK[b.priority] ? a.priority : b.priority,
    minutes: a.minutes + b.minutes,
    intense: a.intense || b.intense,
    heavyLower: a.heavyLower || b.heavyLower,
    lowerGroups: lowerGroupsOf(a, b),
    intenseRun: a.intenseRun || b.intenseRun,
    strength: !intenseOutsideStrength(a) && !intenseOutsideStrength(b),
    members: [refOf(a), refOf(b)],
  };
}

export function combineOccurrences(
  occurrences: readonly WeekOccurrence[],
  combinations: readonly SessionCombination[] = [],
): PlacementUnit[] {
  const used = new Set<WeekOccurrence>();
  const units: PlacementUnit[] = [];
  const freeOf = (key: string) =>
    occurrences.filter((o) => o.planSessionKey === key && !o.fixedOn && !used.has(o));
  for (const combination of combinations) {
    const [firstKey, secondKey] = combination.keys;
    const firsts = freeOf(firstKey);
    const seconds = freeOf(secondKey);
    const pairs = Math.min(combination.weeklyFrequency, firsts.length, seconds.length);
    for (let i = 0; i < pairs; i += 1) {
      const first = at(firsts, i);
      const second = at(seconds, i);
      used.add(first);
      used.add(second);
      units.push(mergeOccurrences(first, second));
    }
  }
  for (const occurrence of occurrences) {
    if (!used.has(occurrence)) units.push({ ...occurrence, members: [refOf(occurrence)] });
  }
  return units;
}

export function sharesSession(a: PlacementUnit, b: PlacementUnit): boolean {
  return a.members.some((m) => b.members.some((n) => n.planSessionKey === m.planSessionKey));
}
