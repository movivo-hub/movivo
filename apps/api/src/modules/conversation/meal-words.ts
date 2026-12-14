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

export function mealSlotFromText(text: string | null | undefined): MealSlot | null {
  if (!text) return null;
  const t = fold(text).trim();
  let best: { at: number; slot: MealSlot } | null = null;
  for (const [pattern, slot] of MEAL_WORDS) {
    const match = pattern.exec(t);
    if (match && (best === null || match.index < best.at)) best = { at: match.index, slot };
  }
  return best?.slot ?? null;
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

export function mealChoiceFrom(text: string, choices: readonly MealSlot[]): MealSlot | null {
  const t = plain(text);
  const number = /^(?:(?:opcao|numero|a|o) )?(\d)$/.exec(t);
  if (number) return choices[Number(number[1]) - 1] ?? null;
  if (t.split(' ').length > 5) return null;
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
