import type { MealSlot, PlannedMeal } from '@movivo/shared';

import { meanOf, menuKcal } from './menu';

const WORTH_SAYING_KCAL = 100;
const MAX_MISS = 0.5;
const EFFORT_KCAL = 50;
const SKIPPABLE_PROTEIN_G = 12;
const STARCHES = 'arroz, massa, batata, mandioca ou pão';

const CUTS = [
  { share: 1 / 2, text: 'coma metade da porção' },
  { share: 1 / 3, text: 'tire um terço da porção' },
] as const;

const PLACES: ReadonlyArray<{ slots: readonly MealSlot[]; text: string }> = [
  { slots: ['DINNER'], text: 'no jantar' },
  { slots: ['LUNCH', 'DINNER'], text: 'no almoço e no jantar' },
  { slots: ['LUNCH'], text: 'no almoço' },
];

interface Change {
  kcal: number;
  effort: number;
  text: string;
}

type Menu = readonly Pick<PlannedMeal, 'slot' | 'options'>[];

function withoutPreWorkout(menu: Menu): Change[] {
  const options = menu.find(({ slot }) => slot === 'PRE_WORKOUT')?.options ?? [];
  const proteinG = meanOf(options.map(({ totals }) => totals.proteinG));
  if (options.length === 0 || proteinG > SKIPPABLE_PROTEIN_G) return [];
  const kcal = meanOf(options.map(({ totals }) => totals.energyKcal));
  return [{ kcal, effort: 0, text: 'pule o pré-treino' }];
}

function smallerPortions(menu: Menu, isStarch: (foodId: string) => boolean): Change[] {
  const starchKcal = (slot: MealSlot) =>
    meanOf(
      (menu.find((meal) => meal.slot === slot)?.options ?? []).map(({ items }) =>
        items
          .filter(({ foodId }) => isStarch(foodId))
          .reduce((sum, item) => sum + item.energyKcal, 0),
      ),
    );
  const places = PLACES.filter(({ slots }) => slots.every((slot) => starchKcal(slot) > 0));
  return CUTS.flatMap((cut) =>
    places.map(({ slots, text }) => ({
      kcal: slots.reduce((sum, slot) => sum + starchKcal(slot), 0) * cut.share,
      effort: slots.length,
      text: `${cut.text} de ${STARCHES} ${text}`,
    })),
  );
}

export function restDayNote(
  menu: Menu,
  restDayKcal: number,
  isStarch: (foodId: string) => boolean,
): string | null {
  const wanted = menuKcal(menu) - restDayKcal;
  if (wanted < WORTH_SAYING_KCAL) return null;
  const skip = withoutPreWorkout(menu);
  const less = smallerPortions(menu, isStarch);
  const both = skip.flatMap((a) =>
    less.map((b) => ({
      kcal: a.kcal + b.kcal,
      effort: a.effort + b.effort,
      text: `${a.text} e ${b.text}`,
    })),
  );
  const missOf = ({ kcal }: Change) => Math.abs(kcal - wanted);
  const costOf = (change: Change) => missOf(change) + change.effort * EFFORT_KCAL;
  const [best] = [...skip, ...less, ...both].sort((a, b) => costOf(a) - costOf(b));
  if (!best || missOf(best) > wanted * MAX_MISS) return null;
  return `Nos dias sem treino, ${best.text}. O resto do cardápio continua igual.`;
}
