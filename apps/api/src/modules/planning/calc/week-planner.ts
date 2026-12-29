import type { DaySlot, SessionCombination, SessionPriority, Weekday } from '@movivo/shared';

import { combineOccurrences, sharesSession, type PlacementUnit } from './combined-sessions';
import { hybridRulesFor, type HybridRules } from './params';
import { at } from './util';

export interface WeekOccurrence {
  planSessionKey: string;
  occurrence: number;
  priority: SessionPriority;
  minutes: number;
  intense: boolean;
  heavyLower: boolean;
  lowerGroups?: readonly string[] | null;
  intenseRun: boolean;
  strength?: boolean;
  fixedOn?: string;
  done?: boolean;
}

export interface WindowOfDay {
  slot: DaySlot;
  maxMinutes: number;
}

export interface WeekInput {
  weekStart: string;
  notBefore: string;
  windows: Readonly<Partial<Record<Weekday, readonly WindowOfDay[]>>>;
  occurrences: readonly WeekOccurrence[];
  rules: HybridRules;
  minEasyDaysBetweenIntense: number;
  modalities: readonly string[];
  combinations?: readonly SessionCombination[];
  proportional?: boolean;
}

export interface Assignment {
  planSessionKey: string;
  occurrence: number;
  date: string;
  slot: DaySlot;
}

export interface Dropped {
  planSessionKey: string;
  occurrence: number;
  reason: string;
}

export interface WeekPlan {
  assignments: Assignment[];
  dropped: Dropped[];
  relaxedSpacing: boolean;
}

const WEEKDAYS: readonly Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];
const PRIORITY_WEIGHT: Record<SessionPriority, number> = {
  KEY: 100,
  IMPORTANT: 10,
  COMPLEMENTARY: 1,
};
const SLOT_ORDER: Record<DaySlot, number> = { MORNING: 0, AFTERNOON: 1, EVENING: 2, ANY: 3 };
const NODE_LIMIT = 300_000;
const DOES_NOT_FIT =
  'não coube na semana sem violar a disponibilidade ou o espaçamento entre sessões intensas';
const WEEK_ALREADY_STARTED =
  'a semana já começou: entram só as sessões que cabem com folga nos dias que restam';

export function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function mondayOf(iso: string): string {
  const date = new Date(`${iso}T00:00:00.000Z`);
  const offset = (date.getUTCDay() + 6) % 7;
  return addDays(iso, -offset);
}

interface Placed {
  occurrence: PlacementUnit;
  day: number;
  slot: DaySlot;
}

function fitSlots(windows: readonly WindowOfDay[], minutes: readonly number[]): DaySlot[] | null {
  const free = windows.map((w, index) => ({ ...w, index }));
  const result: DaySlot[] = new Array(minutes.length);
  const order = minutes.map((need, i) => ({ need, i })).sort((a, b) => b.need - a.need);
  for (const { need, i } of order) {
    const candidates = free
      .filter((w) => w.maxMinutes >= need)
      .sort((a, b) => a.maxMinutes - b.maxMinutes || SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
    const chosen = candidates[0];
    if (!chosen) return null;
    free.splice(free.indexOf(chosen), 1);
    result[i] = chosen.slot;
  }
  return result;
}

function shareLowerGroup(a: WeekOccurrence, b: WeekOccurrence): boolean {
  if (!a.lowerGroups || !b.lowerGroups) return true;
  return a.lowerGroups.some((group) => b.lowerGroups?.includes(group));
}

export function planWeek(input: WeekInput): WeekPlan {
  const rules = hybridRulesFor(input.rules, input.modalities);
  const minEasyDaysBetweenIntense = input.modalities.includes('RUNNING')
    ? input.minEasyDaysBetweenIntense
    : 0;
  const firstDay = Math.max(
    0,
    Math.round(
      (Date.parse(`${input.notBefore}T00:00:00Z`) - Date.parse(`${input.weekStart}T00:00:00Z`)) /
        86_400_000,
    ),
  );
  const minGapDaysIntenseLower =
    rules.hoursBetweenHeavyLowerAndIntenseRun === null
      ? 0
      : Math.ceil(rules.hoursBetweenHeavyLowerAndIntenseRun / 24);

  const fixed: Placed[] = [];
  const free: PlacementUnit[] = [];
  const units = combineOccurrences(input.occurrences, input.combinations);
  for (const occurrence of units) {
    if (occurrence.fixedOn) {
      const day = Math.round(
        (Date.parse(`${occurrence.fixedOn}T00:00:00Z`) -
          Date.parse(`${input.weekStart}T00:00:00Z`)) /
          86_400_000,
      );
      if (day <= 6 && (occurrence.done || day >= firstDay)) {
        fixed.push({ occurrence, day, slot: 'ANY' });
      }
    } else {
      free.push(occurrence);
    }
  }
  free.sort(
    (a, b) =>
      PRIORITY_WEIGHT[b.priority] - PRIORITY_WEIGHT[a.priority] ||
      b.minutes - a.minutes ||
      a.planSessionKey.localeCompare(b.planSessionKey) ||
      a.occurrence - b.occurrence,
  );

  const midweek = input.proportional === true && firstDay > 0;
  const trained = fixed.filter((p) => p.occurrence.done);
  const trainedDays = new Set(trained.map((p) => p.day).filter((day) => day >= 0)).size;
  const share = Math.max(1, Math.round((free.length * (7 - firstDay)) / 7));
  const left = units.length - fixed.length - trainedDays;
  const room = midweek ? Math.max(0, Math.min(share, left)) : free.length;

  const dayWindows = (day: number) => input.windows[at(WEEKDAYS, day)] ?? [];

  function compatible(
    placed: readonly Placed[],
    day: number,
    occ: PlacementUnit,
    relaxed: boolean,
  ): boolean {
    const sameDay = placed.filter((p) => p.day === day);
    if (sameDay.length > 0 && !rules.allowTwoSessionsSameDay) return false;
    if (sameDay.length >= 2) return false;
    for (const other of placed) {
      const gap = Math.abs(other.day - day);
      if (sharesSession(other.occurrence, occ) && gap < 2) return false;
      if (relaxed) continue;
      if (
        occ.intense &&
        other.occurrence.intense &&
        !occ.strength &&
        !other.occurrence.strength &&
        gap <= minEasyDaysBetweenIntense
      ) {
        return false;
      }
      if (
        occ.heavyLower &&
        other.occurrence.heavyLower &&
        gap < 2 &&
        shareLowerGroup(occ, other.occurrence)
      ) {
        return false;
      }
      const lowerVsRun =
        (occ.heavyLower && other.occurrence.intenseRun) ||
        (occ.intenseRun && other.occurrence.heavyLower);
      if (lowerVsRun && gap < minGapDaysIntenseLower) return false;
    }
    return true;
  }

  function slotsFor(placed: readonly Placed[], day: number, occ: PlacementUnit): DaySlot[] | null {
    const sameDay = placed.filter((p) => p.day === day);
    const windows = dayWindows(day);
    if (windows.length === 0) return null;
    return fitSlots(windows, [...sameDay.map((p) => p.occurrence.minutes), occ.minutes]);
  }

  const suffixWeight: number[] = new Array(free.length + 1).fill(0);
  for (let i = free.length - 1; i >= 0; i -= 1) {
    suffixWeight[i] = at(suffixWeight, i + 1) + PRIORITY_WEIGHT[at(free, i).priority];
  }

  function spreadOf(placed: readonly Placed[]): number {
    const days = [...new Set(placed.map((p) => p.day))].sort((a, b) => a - b);
    let sum = 0;
    for (let i = 1; i < days.length; i += 1) sum += (at(days, i) - at(days, i - 1) - 2) ** 2;
    return sum;
  }

  type Best = { score: number; spread: number; placed: Placed[] };
  const fixedScore = fixed.reduce((s, p) => s + PRIORITY_WEIGHT[p.occurrence.priority], 0);

  function bestPlacement(relaxed: boolean): Best {
    let best: Best = { score: -1, spread: Number.POSITIVE_INFINITY, placed: [] };
    let nodes = 0;
    function search(index: number, placed: Placed[], score: number): void {
      nodes += 1;
      if (nodes > NODE_LIMIT) return;
      if (index === free.length) {
        const spread = spreadOf(placed);
        if (score > best.score || (score === best.score && spread < best.spread)) {
          best = { score, spread, placed: [...placed] };
        }
        return;
      }
      if (score + at(suffixWeight, index) < best.score) return;
      const occ = at(free, index);
      const full = placed.length - fixed.length >= room;
      for (let day = firstDay; day <= 6 && !full; day += 1) {
        if (!compatible(placed, day, occ, relaxed)) continue;
        const slots = slotsFor(placed, day, occ);
        if (!slots) continue;
        placed.push({ occurrence: occ, day, slot: slots[slots.length - 1] ?? 'ANY' });
        search(index + 1, placed, score + PRIORITY_WEIGHT[occ.priority]);
        placed.pop();
      }
      search(index + 1, placed, score);
    }
    search(0, [...fixed], fixedScore);
    return best;
  }

  const strict = bestPlacement(false);
  const everything = fixedScore + at(suffixWeight, 0);
  const loose = strict.score < everything && !midweek ? bestPlacement(true) : strict;
  const relaxedSpacing = loose.score > strict.score;
  let result = relaxedSpacing ? loose.placed : strict.placed;
  const occupiedDays = () =>
    new Set(result.filter((p) => !p.occurrence.done).map((p) => p.day)).size;
  const availableDays = 7 - firstDay;
  if (rules.minRestDaysPerWeek !== null && firstDay === 0) {
    while (availableDays - occupiedDays() < rules.minRestDaysPerWeek) {
      const removable = result
        .filter((p) => !p.occurrence.fixedOn)
        .sort(
          (a, b) => PRIORITY_WEIGHT[a.occurrence.priority] - PRIORITY_WEIGHT[b.occurrence.priority],
        )[0];
      if (!removable) break;
      result = result.filter((p) => p !== removable);
    }
  }

  const placedUnits = new Set(result.map((p) => p.occurrence));
  const assignments: Assignment[] = result
    .filter((p) => !p.occurrence.done)
    .flatMap((p) =>
      p.occurrence.members.map((member) => ({
        planSessionKey: member.planSessionKey,
        occurrence: member.occurrence,
        date: addDays(input.weekStart, p.day),
        slot: p.slot,
      })),
    )
    .sort((a, b) => a.date.localeCompare(b.date) || SLOT_ORDER[a.slot] - SLOT_ORDER[b.slot]);
  const dropped: Dropped[] = free
    .filter((unit) => !placedUnits.has(unit))
    .flatMap((unit) =>
      unit.members.map((member) => ({
        planSessionKey: member.planSessionKey,
        occurrence: member.occurrence,
        reason: midweek ? WEEK_ALREADY_STARTED : DOES_NOT_FIT,
      })),
    );
  return { assignments, dropped, relaxedSpacing };
}
