export const DEFAULT_TIMEZONE = 'America/Sao_Paulo';

export interface StudentNow {
  data: string;
  diaDaSemana: string;
  hora: string;
  fuso: string;
}

const WEEKDAYS = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

const DAY_MS = 86_400_000;
const YEAR_DIGITS = 4;
const MONTH_DAY_START = 5;

function validTimezone(timezone: string | null | undefined): string {
  if (!timezone) return DEFAULT_TIMEZONE;
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone: timezone });
    return timezone;
  } catch {
    return DEFAULT_TIMEZONE;
  }
}

function localParts(at: Date, timezone: string): Record<string, string> {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(at);
  return Object.fromEntries(parts.map((part) => [part.type, part.value]));
}

export function weekdayOf(date: string): string {
  return WEEKDAYS[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? '';
}

export function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export function studentNow(at: Date, timezone: string | null | undefined): StudentNow {
  const fuso = validTimezone(timezone);
  const value = localParts(at, fuso);
  const data = `${value.year}-${value.month}-${value.day}`;
  return { data, diaDaSemana: weekdayOf(data), hora: `${value.hour}:${value.minute}`, fuso };
}

export function localDate(at: Date, timezone: string | null | undefined): string {
  return studentNow(at, timezone).data;
}

export function localDateTime(at: Date, timezone: string | null | undefined): string {
  const local = studentNow(at, timezone);
  return `${local.data} ${local.hora}`;
}

export function ageOn(birthDate: string, today: string): number {
  const age = Number(today.slice(0, YEAR_DIGITS)) - Number(birthDate.slice(0, YEAR_DIGITS));
  return today.slice(MONTH_DAY_START) < birthDate.slice(MONTH_DAY_START) ? age - 1 : age;
}
