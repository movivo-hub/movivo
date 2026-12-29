import { describe, expect, it } from 'vitest';

import type { MealItem, MealOption, MealSlot } from '@movivo/shared';

import { restDayNote } from './rest-day';

const food = (foodId: string, energyKcal: number) => ({ foodId, energyKcal }) as MealItem;

const option = (starchKcal: number, otherKcal: number, proteinG = 30) =>
  ({
    items: [food('arroz', starchKcal), food('frango', otherKcal)],
    totals: { energyKcal: starchKcal + otherKcal, proteinG },
  }) as MealOption;

const meal = (slot: MealSlot, ...options: MealOption[]) => ({ slot, options });

const note = (menu: ReturnType<typeof meal>[], restDayKcal: number) =>
  restDayNote(menu, restDayKcal, (foodId) => foodId === 'arroz');

const LUNCH = meal('LUNCH', option(260, 440), option(240, 460));
const DINNER = meal('DINNER', option(200, 400), option(200, 400));

describe('o que muda no cardápio dos dias sem treino', () => {
  it('diferença pequena não pede mudança nenhuma', () => {
    expect(note([LUNCH, DINNER], 1_210)).toBeNull();
  });

  it('corta só no jantar quando basta', () => {
    expect(note([LUNCH, DINNER], 1_190)).toBe(
      'Nos dias sem treino, coma metade da porção de arroz, massa, batata, mandioca ou pão no jantar. O resto do cardápio continua igual.',
    );
  });

  it('soma almoço e jantar quando a diferença é maior, sem pedir menos da metade', () => {
    expect(note([LUNCH, DINNER], 1_075)).toContain(
      'coma metade da porção de arroz, massa, batata, mandioca ou pão no almoço e no jantar',
    );
    expect(note([LUNCH, DINNER], 1_000)).toContain('coma metade da porção');
  });

  it('muda o mínimo de refeições: um corte menor ganha de dois cortes exatos', () => {
    expect(note([LUNCH, meal('DINNER', option(330, 400))], 1_320)).toContain(
      'tire um terço da porção de arroz, massa, batata, mandioca ou pão no jantar',
    );
  });

  it('pré-treino leve sai antes de mexer no prato', () => {
    const snack = meal('PRE_WORKOUT', option(150, 30, 4), option(130, 50, 4));
    expect(note([snack, LUNCH, DINNER], 1_340)).toBe(
      'Nos dias sem treino, pule o pré-treino. O resto do cardápio continua igual.',
    );
    expect(note([snack, LUNCH, DINNER], 1_070)).toContain(
      'pule o pré-treino e coma metade da porção de arroz, massa, batata, mandioca ou pão no almoço e no jantar',
    );
  });

  it('pré-treino com proteína continua no dia sem treino', () => {
    const shake = meal('PRE_WORKOUT', option(100, 100, 25));
    expect(note([shake, LUNCH, DINNER], 1_300)).not.toContain('pré-treino');
  });

  it('jantar sem arroz, massa ou pão deixa o corte para o almoço', () => {
    expect(note([LUNCH, meal('DINNER', option(0, 500))], 1_075)).toContain('no almoço. O resto');
  });

  it('sem onde cortar perto do necessário, não inventa orientação', () => {
    expect(note([meal('LUNCH', option(0, 700)), meal('DINNER', option(0, 600))], 1_000)).toBeNull();
    expect(note([meal('LUNCH', option(60, 700)), { slot: 'DINNER', options: [] }], 400)).toBeNull();
  });
});
