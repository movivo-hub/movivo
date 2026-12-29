import type { AvailabilityWindow, DaySlot } from '@movivo/shared';

import type { ScheduleRequestOutput } from './schedule-request-task';

type Routine = NonNullable<ScheduleRequestOutput['routine']>;

export interface CurrentAvailability {
  windows: readonly AvailabilityWindow[];
  maxSessionsPerWeek: number;
}

const SLOT_LABEL: Readonly<Record<DaySlot, string>> = {
  MORNING: 'de manhã',
  AFTERNOON: 'à tarde',
  EVENING: 'à noite',
  ANY: 'no horário que for melhor no dia',
};

export function slotLabel(slot: DaySlot): string {
  return SLOT_LABEL[slot];
}

export function planInstruction({ instruction, training }: Routine): string {
  return training && !instruction.includes(training) ? `${instruction} ${training}` : instruction;
}

export function alreadyInSlot(slot: DaySlot, current: CurrentAvailability | null): boolean {
  const windows = current?.windows ?? [];
  return windows.length > 0 && windows.every((window) => window.slot === slot);
}

export function isSlotOnlyChange(routine: Routine, current: CurrentAvailability | null): boolean {
  if (!routine.slot || !current) return false;
  if (routine.addModality || routine.removeModalities.length > 0) return false;
  if (routine.goal || routine.training || routine.venues?.length) return false;
  const days = new Set(current.windows.map((window) => window.weekday));
  const sameDays =
    routine.weekdays.length === 0 ||
    (routine.weekdays.length === days.size && routine.weekdays.every((day) => days.has(day)));
  const sameMinutes =
    routine.sessionMinutes === null ||
    current.windows.every((window) => window.maxMinutes === routine.sessionMinutes);
  const sameCount =
    routine.daysPerWeek === null || routine.daysPerWeek === current.maxSessionsPerWeek;
  return sameDays && sameMinutes && sameCount;
}
