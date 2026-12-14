import { type DailyTargets, type MealSlot, type NutritionPlanStructure } from '@movivo/shared';

export const MEAL_CLOCK: Readonly<Partial<Record<MealSlot, string>>> = {
  BREAKFAST: '07:30',
  MORNING_SNACK: '10:00',
  LUNCH: '12:30',
  AFTERNOON_SNACK: '15:30',
  DINNER: '19:30',
  SUPPER: '21:30',
};

export const SUMMARY_DEADLINE = '23:30';
export const SUMMARY_EARLIEST = '19:00';
export const SUMMARY_QUIET_MINUTES = 15;

const TRACKED: ReadonlySet<MealSlot> = new Set(Object.keys(MEAL_CLOCK) as MealSlot[]);

export function trackedSlots(structure: Pick<NutritionPlanStructure, 'meals'>): MealSlot[] {
  return structure.meals.map((meal) => meal.slot).filter((slot) => TRACKED.has(slot));
}

export function toMinutes(time: string): number {
  const [hours, minutes] = time.split(':').map(Number);
  return (hours ?? 0) * 60 + (minutes ?? 0);
}

export function closestMeal(localTime: string, slots: readonly MealSlot[]): MealSlot {
  const timed = slots.filter((slot) => TRACKED.has(slot));
  const candidates = timed.length > 0 ? timed : [...TRACKED];
  const now = toMinutes(localTime);
  const distance = (slot: MealSlot) => Math.abs(toMinutes(MEAL_CLOCK[slot] as string) - now);
  return candidates.reduce((best, slot) => (distance(slot) < distance(best) ? slot : best));
}

export interface LogReminder {
  at: string;
  quietSince: string | null;
}

export const LOG_REMINDERS: readonly LogReminder[] = [
  { at: '08:00', quietSince: null },
  { at: '12:00', quietSince: '00:00' },
  { at: '19:00', quietSince: null },
  { at: '21:30', quietSince: '19:00' },
];

export function logReminderAt(localTime: string): LogReminder | null {
  return LOG_REMINDERS.find((reminder) => reminder.at === localTime) ?? null;
}

export function reminderIsQuieted(reminder: LogReminder, loggedAt: readonly string[]): boolean {
  const since = reminder.quietSince;
  return since !== null && loggedAt.some((time) => time >= since && time < reminder.at);
}

export function logReminderMessage(at: string, firstName: string | null): string {
  const name = firstName ? `, ${firstName}` : '';
  const lead = (text: string) =>
    firstName ? `${firstName}, ${text}` : text.charAt(0).toUpperCase() + text.slice(1);
  switch (at) {
    case '08:00':
      return `Bom dia${name}! Lembrete do dia: registre por aqui as suas refeições de hoje. Pode mandar foto, áudio ou texto, e me diga qual refeição é (café da manhã, almoço, lanche...).`;
    case '12:00':
      return lead(
        'não esquece de registrar as suas refeições de hoje: manda foto, áudio ou texto e me diz qual refeição é.',
      );
    case '19:00':
      return `Boa noite${name}! Já registrou as suas refeições de hoje? Manda foto, áudio ou texto do que comeu e me diz qual refeição foi.`;
    default:
      return lead(
        'antes de fechar o dia: se faltou registrar alguma refeição, manda aqui (foto, áudio ou texto) e me diz qual refeição foi.',
      );
  }
}

export interface LoggedMeal {
  slot: MealSlot;
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
  createdAt: Date;
}

export interface DayTotals {
  energyKcal: number;
  proteinG: number;
  carbsG: number;
  fatG: number;
}

export function dayTotals(meals: readonly LoggedMeal[]): DayTotals {
  const sum = (pick: (meal: LoggedMeal) => number) =>
    Math.round(meals.reduce((total, meal) => total + pick(meal), 0));
  return {
    energyKcal: sum((m) => m.energyKcal),
    proteinG: sum((m) => m.proteinG),
    carbsG: sum((m) => m.carbsG),
    fatG: sum((m) => m.fatG),
  };
}

export function missingSlots(
  planned: readonly MealSlot[],
  logged: readonly LoggedMeal[],
): MealSlot[] {
  const done = new Set(logged.map((meal) => meal.slot));
  return planned.filter((slot) => !done.has(slot));
}

export function dayIsClosable(input: {
  planned: readonly MealSlot[];
  logged: readonly LoggedMeal[];
  localTime: string;
  now: Date;
}): boolean {
  const { planned, logged, localTime, now } = input;
  const minutes = toMinutes(localTime);
  if (minutes >= toMinutes(SUMMARY_DEADLINE)) return true;
  if (minutes < toMinutes(SUMMARY_EARLIEST)) return false;
  if (planned.length === 0 || missingSlots(planned, logged).length > 0) return false;
  const last = Math.max(...logged.map((meal) => meal.createdAt.getTime()));
  return now.getTime() - last >= SUMMARY_QUIET_MINUTES * 60_000;
}

export function targetKcal(targets: DailyTargets): number {
  return Math.round((targets.energyKcal.min + targets.energyKcal.max) / 2);
}

const num = (value: number) => value.toLocaleString('pt-BR');
export const litersLabel = (ml: number) =>
  `${(ml / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} L`;

export function daySummaryBlock(input: {
  firstName: string | null;
  totals: DayTotals;
  waterMl: number | null;
}): string {
  const { firstName, totals, waterMl } = input;
  const lines = [
    `${firstName ? `${firstName}, seu` : 'Seu'} registro nutricional total do dia ficou assim:`,
    `Calorias consumidas: ${num(totals.energyKcal)} kcal`,
    `Proteínas: ${num(totals.proteinG)} g`,
    `Carboidratos: ${num(totals.carbsG)} g`,
    `Gorduras: ${num(totals.fatG)} g`,
  ];
  if (waterMl !== null && waterMl > 0) lines.push('', `Água: ${litersLabel(waterMl)}`);
  return lines.join('\n');
}

export function numbersIn(value: unknown): number[] {
  if (typeof value === 'number' && Number.isFinite(value)) return [value];
  if (Array.isArray(value)) return value.flatMap(numbersIn);
  if (value && typeof value === 'object') return Object.values(value).flatMap(numbersIn);
  return [];
}

export function unknownNumbers(text: string, allowed: readonly number[]): string[] {
  const found = text.match(/\d{1,3}(?:\.\d{3})+(?:,\d+)?|\d+(?:[.,]\d+)?/g) ?? [];
  return found.filter((raw) => {
    const thousands = /^\d{1,3}(?:\.\d{3})+/.test(raw);
    const n = Number((thousands ? raw.replaceAll('.', '') : raw).replace(',', '.'));
    if (n <= 12) return false;
    return !allowed.some((a) => Math.abs(n - a) <= Math.max(1, Math.abs(a) * 0.03));
  });
}

export function mealChoices(planned: readonly MealSlot[], logged: readonly MealSlot[]): MealSlot[] {
  const base = planned.length > 0 ? [...new Set(planned)] : [...TRACKED];
  const done = new Set(logged);
  const open = base.filter((slot) => !done.has(slot));
  return open.length > 0 ? open : base;
}
