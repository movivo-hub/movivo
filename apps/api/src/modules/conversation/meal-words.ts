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

export function mealSlotsInText(text: string | null | undefined): MealSlot[] {
  if (!text) return [];
  const t = fold(text).trim();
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

export function mentionsOlderDay(text: string): boolean {
  return /\b(anteontem|(semana|mes) passad[oa]|(outro|outros) dias?|dias atras)\b/.test(fold(text));
}

export function mentionsYesterday(text: string | null | undefined): boolean {
  if (!text) return false;
  const t = fold(text);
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

export function mealChoiceFrom(text: string, choices: readonly MealSlot[]): MealSlot | null {
  const t = plain(text);
  const number = /^(?:(?:opcao|numero|a|o) )?(\d)$/.exec(t);
  if (number) return choices[Number(number[1]) - 1] ?? null;
  const words = t.split(' ').length;
  const belongs = words <= 10 ? mealItBelongsTo(t) : null;
  if (belongs) return belongs;
  if (words > 5 || /\bnao\b/.test(t)) return null;
  const snacks = choices.filter((slot) => SNACKS.has(slot));
  if (/^(?:(?:o|um|foi|era) )?lanche$/.test(t) && snacks.length === 1) return snacks[0] as MealSlot;
  return mealSlotFromText(t);
}

export function isBareConfirmation(text: string): boolean {
  const t = plain(text);
  return (
    /^(?:eu )?(?:comi|foi|era) (?:isso|esse|essa|isto)(?: ai| mesmo| sim)?$/.test(t) ||
    /^(?:isso mesmo|comi sim|foi isso)$/.test(t)
  );
}
