import { normalizeForMatch } from '../../core/attendance-rules/text-normalize';
import { addDays, mondayOf } from '../planning/calc/week-planner';

export interface WeekSession {
  scheduledSessionId: string;
  planSessionKey: string;
  title: string;
  date: string;
  slot: 'MORNING' | 'AFTERNOON' | 'EVENING' | 'ANY';
}

const WEEKDAY_WORDS: ReadonlyArray<[RegExp, number]> = [
  [/\bdomingo\b/, 0],
  [/\bsegunda\b/, 1],
  [/\bterca\b/, 2],
  [/\bquarta\b/, 3],
  [/\bquinta\b/, 4],
  [/\bsexta\b/, 5],
  [/\bsabado\b|\bsabadao\b/, 6],
];

export function resolveDay(text: string | null | undefined, today: string): string | null {
  if (!text) return null;
  const t = normalizeForMatch(text);
  if (/\bdepois de amanha\b/.test(t)) return addDays(today, 2);
  if (/\bamanha\b/.test(t)) return addDays(today, 1);
  if (/\bhoje\b|\bagora\b/.test(t)) return today;
  const todayDow = new Date(`${today}T00:00:00Z`).getUTCDay();
  for (const [pattern, dow] of WEEKDAY_WORDS) {
    if (pattern.test(t)) return addDays(today, (dow - todayDow + 7) % 7);
  }
  return null;
}

const GROUP_WORDS: ReadonlyArray<[RegExp, RegExp]> = [
  [/\bperna|\binferior|\bquadr|\bleg/, /perna|inferior|quadr|gluteo|posterior|lower|legs/],
  [/\bsuperior|\bupper/, /superior|upper|peito|costas|ombro/],
  [/\bpeito|\bpush|\bempurr/, /peito|push|empurr/],
  [/\bcostas|\bpull|\bpux/, /costas|pull|pux/],
  [/\bombro/, /ombro|push|empurr/],
  [/\bbraco|\bbiceps|\btriceps/, /braco|biceps|triceps/],
  [/\bgluteo/, /gluteo|inferior|lower/],
  [/\bposterior/, /posterior|inferior|lower/],
  [/\bcorrida|\bcorrer|\brodagem|\blongao/, /corrida|rodagem|longao|intervalado|tiro/],
  [/\bhyrox|\bestac/, /hyrox|estac/],
  [/\bcorpo todo|\bfull ?body/, /corpo todo|corpo inteiro|full/],
];

export type SessionMatch =
  | { kind: 'HIT'; session: WeekSession }
  | { kind: 'AMBIGUOUS'; options: WeekSession[] }
  | { kind: 'NONE' };

export function resolveSession(
  mention: string | null | undefined,
  week: readonly WeekSession[],
  today: string,
): SessionMatch {
  if (!mention || week.length === 0) return { kind: 'NONE' };
  const t = normalizeForMatch(mention);
  const unique = (list: WeekSession[]): SessionMatch => {
    const byKey = new Map(list.map((s) => [s.planSessionKey, s]));
    if (list.length === 0) return { kind: 'NONE' };
    if (list.length === 1 || byKey.size === 1)
      return { kind: 'HIT', session: list[0] as WeekSession };
    return { kind: 'AMBIGUOUS', options: list.slice(0, 4) };
  };

  const letter = /\b(?:treino|sessao|ficha)\s+([a-f])\b|^([a-f])$/.exec(t);
  if (letter) {
    const l = (letter[1] ?? letter[2] ?? '').toUpperCase();
    const hits = week.filter(
      (s) =>
        s.planSessionKey.toUpperCase() === l ||
        s.planSessionKey.toUpperCase().endsWith(`_${l}`) ||
        new RegExp(`\\b${l}\\b`).test(s.title.toUpperCase()),
    );
    if (hits.length > 0) return unique(hits);
  }

  const day =
    /\b(?:de|do|da)\s+(hoje|amanha|segunda|terca|quarta|quinta|sexta|sabado|domingo)\b/.exec(t);
  if (day) {
    const date = resolveDay(day[1] ?? null, today);
    const hits = week.filter((s) => s.date === date);
    if (hits.length > 0) return unique(hits);
  }

  for (const [said, inTitle] of GROUP_WORDS) {
    if (!said.test(t)) continue;
    const hits = week.filter((s) =>
      inTitle.test(normalizeForMatch(`${s.title} ${s.planSessionKey}`)),
    );
    if (hits.length > 0) return unique(hits);
  }
  return { kind: 'NONE' };
}

const CANNOT_TRAIN =
  /\bnao (vou |vai )?(consigo|conseguir|consegui|posso|poder|da|dar|rola|rolar|tenho (tempo|como))\b|\b(sem tempo|compromisso|viajo|viajar|viajando|viagem)\b/;

export function saysCannotTrain(text: string): boolean {
  return CANNOT_TRAIN.test(normalizeForMatch(text));
}

const daysApart = (a: string, b: string) =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`));

export function nearestFreeDay(
  target: string,
  except: string,
  week: readonly WeekSession[],
  today: string,
): string | null {
  const busy = new Set([except, target, ...week.map((session) => session.date)]);
  const [nearest] = Array.from({ length: 7 }, (_, index) => addDays(mondayOf(today), index))
    .filter((day) => day > today && !busy.has(day))
    .sort((a, b) => daysApart(a, target) - daysApart(b, target));
  return nearest ?? null;
}

const WEEKDAY_NAME = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export function dayLabel(date: string, today: string): string {
  if (date === today) return 'hoje';
  if (date === addDays(today, 1)) return 'amanhã';
  return WEEKDAY_NAME[new Date(`${date}T00:00:00Z`).getUTCDay()] ?? date;
}
