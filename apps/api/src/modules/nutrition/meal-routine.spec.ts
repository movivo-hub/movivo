import { describe, expect, it } from 'vitest';

import {
  closestMeal,
  dayIsClosable,
  daySummaryBlock,
  dayTotals,
  missingSlots,
  numbersIn,
  trackedSlots,
  unknownNumbers,
  type LoggedMeal,
} from './meal-routine';

const meal = (slot: LoggedMeal['slot'], createdAt: string, kcal = 500): LoggedMeal => ({
  slot,
  energyKcal: kcal,
  proteinG: 30,
  carbsG: 50,
  fatG: 15,
  fiberG: 6,
  foods: [],
  createdAt: new Date(createdAt),
});

describe('rotina alimentar', () => {
  it('sem resposta, a refeição vem do horário mais próximo entre as do plano', () => {
    expect(closestMeal('12:10', ['BREAKFAST', 'MORNING_SNACK', 'LUNCH', 'DINNER'])).toBe('LUNCH');
    expect(closestMeal('17:00', ['BREAKFAST', 'LUNCH', 'DINNER'])).toBe('DINNER');
    expect(closestMeal('15:00', ['PRE_WORKOUT', 'AFTERNOON_SNACK'])).toBe('AFTERNOON_SNACK');
    expect(closestMeal('06:00', ['PRE_WORKOUT'])).toBe('BREAKFAST');
    expect(closestMeal('23:50', [])).toBe('SUPPER');
  });

  it('pré e pós-treino não entram no registro do dia', () => {
    expect(
      trackedSlots({
        meals: [
          { slot: 'BREAKFAST' },
          { slot: 'PRE_WORKOUT' },
          { slot: 'LUNCH' },
          { slot: 'POST_WORKOUT' },
        ] as never,
      }),
    ).toEqual(['BREAKFAST', 'LUNCH']);
  });

  it('o dia fecha quando tudo foi registrado e o aluno parou, ou às 23:30', () => {
    const planned = ['BREAKFAST', 'LUNCH', 'DINNER'] as const;
    const logged = [
      meal('BREAKFAST', '2026-11-04T10:00:00Z'),
      meal('LUNCH', '2026-11-04T15:00:00Z'),
      meal('DINNER', '2026-11-04T22:30:00Z'),
    ];
    const at = (iso: string) => new Date(iso);
    expect(
      dayIsClosable({ planned, logged, localTime: '19:45', now: at('2026-11-04T22:40:00Z') }),
    ).toBe(false);
    expect(
      dayIsClosable({ planned, logged, localTime: '20:00', now: at('2026-11-04T22:50:00Z') }),
    ).toBe(true);
    expect(
      dayIsClosable({
        planned,
        logged: logged.slice(0, 2),
        localTime: '21:00',
        now: at('2026-11-05T00:00:00Z'),
      }),
    ).toBe(false);
    expect(
      dayIsClosable({
        planned,
        logged: logged.slice(0, 2),
        localTime: '23:30',
        now: at('2026-11-05T02:30:00Z'),
      }),
    ).toBe(true);
    expect(
      dayIsClosable({ planned, logged, localTime: '18:30', now: at('2026-11-05T12:00:00Z') }),
    ).toBe(false);
    expect(missingSlots(planned, logged.slice(0, 2))).toEqual(['DINNER']);
  });

  it('o resumo traz calorias, macros e água no formato combinado', () => {
    const totals = dayTotals([meal('BREAKFAST', '2026-11-04T10:00:00Z', 2_105)]);
    expect(totals.fiberG).toBe(6);
    expect(daySummaryBlock({ firstName: 'Ana', totals, waterMl: 2_300 })).toBe(
      [
        'Ana, seu registro nutricional total do dia ficou assim:',
        'Calorias consumidas: 2.105 kcal',
        'Proteínas: 30 g',
        'Carboidratos: 50 g',
        'Gorduras: 15 g',
        '',
        'Água: 2,3 L',
      ].join('\n'),
    );
    expect(daySummaryBlock({ firstName: null, totals, waterMl: null })).not.toContain('Água');
  });

  it('só deixa o modelo citar números que vieram dos dados', () => {
    const data = { consumed: { proteinG: 80 }, target: { proteinG: 140 } };
    expect(
      unknownNumbers('Faltam 60 g de proteína e 2 refeições.', [...numbersIn(data), 60]),
    ).toEqual([]);
    expect(unknownNumbers('Você comeu 1.900 kcal hoje.', numbersIn(data))).toEqual(['1.900']);
    expect(unknownNumbers('Foram 81 g de proteína', numbersIn(data))).toEqual([]);
  });
});
