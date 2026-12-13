import type { MealSlot } from '@movivo/shared';

import { MEAL_CLOCK, toMinutes } from './meal-routine';

export interface MealDelay {
  slot: MealSlot;
  at: string;
}

export type ReminderDecision =
  { verdict: 'SEND' } | { verdict: 'SKIP' } | { verdict: 'LATER'; delayMs: number };

const clockOf = (slot: MealSlot): number | null => {
  const clock = MEAL_CLOCK[slot];
  return clock ? toMinutes(clock) : null;
};

export function reminderDecision(
  slot: MealSlot,
  nowTime: string,
  delays: readonly MealDelay[],
): ReminderDecision {
  const now = toMinutes(nowTime);
  const own = delays.find((delay) => delay.slot === slot);
  if (own && now < toMinutes(own.at)) {
    return { verdict: 'LATER', delayMs: (toMinutes(own.at) - now) * 60_000 };
  }
  const ownClock = clockOf(slot);
  const earlierPending = delays.some((delay) => {
    const clock = clockOf(delay.slot);
    return clock !== null && ownClock !== null && clock < ownClock && now < toMinutes(delay.at);
  });
  return earlierPending ? { verdict: 'SKIP' } : { verdict: 'SEND' };
}

export function clockLabel(at: string): string {
  const [hours, minutes] = at.split(':');
  return minutes === '00' ? `${Number(hours)}h` : `${Number(hours)}h${minutes}`;
}
