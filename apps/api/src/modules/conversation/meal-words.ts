import type { MealSlot } from '@movivo/shared';

import { fold } from '../planning/tasks/common';

const MEAL_WORDS: ReadonlyArray<[RegExp, MealSlot]> = [
  [/\bcafe da manha\b|\bdesjejum\b/, 'BREAKFAST'],
  [/\blanche da manha\b|\blanchinho da manha\b/, 'MORNING_SNACK'],
  [/\blanche da tarde\b|\bcafe da tarde\b/, 'AFTERNOON_SNACK'],
  [/\balmoco\b|\balmocei\b|\balmocar\b/, 'LUNCH'],
  [/\bjantar\b|\bjantei\b|\bjanta\b/, 'DINNER'],
  [/\bceia\b/, 'SUPPER'],
  [/\bpre[- ]?treino\b|\bantes do treino\b/, 'PRE_WORKOUT'],
  [/\bdepois do treino\b/, 'POST_WORKOUT'],
  [/\bantes de dormir\b/, 'SUPPER'],
  [/\b(cafe |lanche |refeicao )?pos[- ]?(treino|corrida)\b/, 'POST_WORKOUT'],
  [/\blanche\b|\blanchei\b/, 'AFTERNOON_SNACK'],
  [/^cafe\b|\btomei (o |um )?cafe\b/, 'BREAKFAST'],
];

const LINK = '(?: (?:coisa|prato|comida|que|com|comi|foi|ao?s?|os?|d[aeo]s?|n[ao]s?|meu|minha))';
const COMPARED_TO = [
  ...MEAL_WORDS.map(([word]) => word.source),
  '\\bcafe\\b',
  '\\b(?:ante)?ontem\\b',
];
const COMPARISON = new RegExp(
  `\\b(?:igua(?:l|is)${LINK}*|(?:mesm[oa]s?|parecid[oa]s?|sobr(?:a|as|ou|aram|inha)|rest(?:o|os|inho|ou|aram))${LINK}+) (?:${COMPARED_TO.join('|')})(?: de ontem\\b)?`,
  'g',
);

const withoutComparisons = (text: string) => fold(text).replace(COMPARISON, ' ');

export function mealSlotsInText(text: string | null | undefined): MealSlot[] {
  if (!text) return [];
  const t = withoutComparisons(text).trim();
  const found: Array<{ at: number; end: number; slot: MealSlot }> = [];
  for (const [pattern, slot] of MEAL_WORDS) {
    for (const match of t.matchAll(new RegExp(pattern.source, 'g'))) {
      const at = match.index;
      const end = at + match[0].length;
      if (!found.some((seen) => at < seen.end && end > seen.at)) found.push({ at, end, slot });
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((seen) => seen.slot))];
}

export function mealSlotFromText(text: string | null | undefined): MealSlot | null {
  return mealSlotsInText(text)[0] ?? null;
}

const WRITTEN_DATE =
  /(?:\b(?:dia|hoje|ontem)\s+(\d{1,2})[./](\d{1,2})|(?<![\d.,/])(\d{2})[./](\d{2}))(?!\d|[.,]\d|\s*(?:g|kg|ml|l|kcal)\b)/i;
const WRITTEN_DATE_MAX_DAYS = 30;

export function writtenDaysAgo(text: string, today: string): number | null {
  const [, day, month, bareDay, bareMonth] = WRITTEN_DATE.exec(text) ?? [];
  const monthDay = [month ?? bareMonth, day ?? bareDay].map((part) => part?.padStart(2, '0'));
  const year = Number(today.slice(0, 4));
  const thisYear = [year, ...monthDay].join('-');
  const date = thisYear > today ? [year - 1, ...monthDay].join('-') : thisYear;
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  return days <= WRITTEN_DATE_MAX_DAYS ? days : null;
}

export function mentionsOlderDay(text: string, today: string): boolean {
  const written = writtenDaysAgo(text, today);
  if (written !== null) return written > 1;
  return /\b(anteontem|(semana|mes) passad[oa]|(outro|outros) dias?|dias atras)\b/.test(
    withoutComparisons(text),
  );
}

export function mentionsYesterday(text: string | null | undefined, today: string): boolean {
  if (!text) return false;
  const written = writtenDaysAgo(text, today);
  if (written !== null) return written === 1;
  const t = withoutComparisons(text);
  return /\bontem\b/.test(t) && !/\banteontem\b/.test(t);
}

export function isFoodQuestion(text: string): boolean {
  const t = fold(text);
  const asks =
    /\bquant[ao]s? (calorias|kcal|proteinas?|gramas de proteina|carboidratos?|gorduras?)\b|\bquanto (tem|da) de (proteina|caloria|carboidrato)|\bqual (a caloria|o valor nutricional)\b/.test(
      t,
    );
  const ate = /\b(comi|comeu|almocei|jantei|lanchei|tomei|bebi|registra|pode registrar)\b/.test(t);
  return asks && !ate;
}

const plain = (text: string) =>
  fold(text)
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const SNACKS: ReadonlySet<MealSlot> = new Set(['MORNING_SNACK', 'AFTERNOON_SNACK']);

function mealItBelongsTo(t: string): MealSlot | null {
  const part = /\b(?:sobremesa|junto|parte) (?:d[oa]|com [oa]|n[oa]) (.+)$/.exec(t);
  return part ? (mealSlotsInText(part[1]?.split(' ').slice(0, 4).join(' '))[0] ?? null) : null;
}

const NOT_LISTED = /\bnao (?:tem|esta|ta|aparece|apareceu|achei|vi|veio)\b/;
const IN_THE_LIST = /\b(?:n[ao]s? )?(?:opcoes|opcao|lista|ai|aqui)\b/;
const SHORT_ANSWER_WORDS = 5;

function mealMissingFromList(t: string): MealSlot | null {
  if (!NOT_LISTED.test(t) || !IN_THE_LIST.test(t)) return null;
  const rest = t.replace(NOT_LISTED, ' ').replace(IN_THE_LIST, ' ').replace(/\s+/g, ' ').trim();
  const [slot, another] = mealSlotsInText(rest);
  return slot && !another && rest.split(' ').length <= SHORT_ANSWER_WORDS ? slot : null;
}

export function mealChoiceFrom(text: string, choices: readonly MealSlot[]): MealSlot | null {
  const t = plain(text);
  const number = /^(?:(?:opcao|numero|a|o) )?(\d)$/.exec(t);
  if (number) return choices[Number(number[1]) - 1] ?? null;
  const words = t.split(' ').length;
  const belongs = words <= 10 ? mealItBelongsTo(t) : null;
  if (belongs) return belongs;
  const missing = mealMissingFromList(t);
  if (missing) return missing;
  if (words > SHORT_ANSWER_WORDS || /\bnao\b/.test(t)) return null;
  const snacks = choices.filter((slot) => SNACKS.has(slot));
  if (/^(?:(?:o|um|foi|era) )?lanche$/.test(t) && snacks.length === 1) return snacks[0] as MealSlot;
  return mealSlotFromText(t);
}

export function isBareConfirmation(text: string): boolean {
  const t = plain(text);
  return (
    /^(?:eu )?(?:comi|foi|era) (?:isso|esse|essa|isto)(?: ai| mesmo| sim)?$/.test(t) ||
    /^(?:comi sim|foi isso)$/.test(t) ||
    /^(?:isso|exato|exatamente|certo|certinho|correto|perfeito)(?: (?:mesmo|ai|sim))?$/.test(t)
  );
}

export function asksForMore(text: string): boolean {
  return /\b(?:mais (?:um|uma|uns|umas|dois|duas|\d+)|outr[oa]s?|repeti|de novo|novamente|segund[oa]|tambem)\b/.test(
    fold(text),
  );
}
