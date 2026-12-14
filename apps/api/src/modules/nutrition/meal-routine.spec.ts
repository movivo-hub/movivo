import { describe, expect, it } from 'vitest';

import { gapDaysOf } from '../progress/meal-routine.service';
import {
  closestMeal,
  dayIsClosable,
  daySummaryBlock,
  dayTotals,
  missingSlots,
  logReminderAt,
  logReminderMessage,
  numbersIn,
  reminderIsQuieted,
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
  createdAt: new Date(createdAt),
});

describe('rotina alimentar', () => {
  it('os lembretes de registro saem às 8h, 12h, 19h e 21h30, sem cardápio', () => {
    expect(logReminderAt('08:00')).toEqual({ at: '08:00', quietSince: null });
    expect(logReminderAt('12:00')).toEqual({ at: '12:00', quietSince: '00:00' });
    expect(logReminderAt('19:00')).toEqual({ at: '19:00', quietSince: null });
    expect(logReminderAt('21:30')).toEqual({ at: '21:30', quietSince: '19:00' });
    expect(logReminderAt('12:30')).toBeNull();
  });

  it('o das 12h só sai sem registro de manhã; o das 21h30, sem registro desde as 19h', () => {
    const noon = { at: '12:00', quietSince: '00:00' };
    const night = { at: '21:30', quietSince: '19:00' };
    expect(reminderIsQuieted(noon, ['09:15'])).toBe(true);
    expect(reminderIsQuieted(noon, [])).toBe(false);
    expect(reminderIsQuieted(night, ['13:00'])).toBe(false);
    expect(reminderIsQuieted(night, ['19:40'])).toBe(true);
    expect(reminderIsQuieted({ at: '19:00', quietSince: null }, ['18:59', '19:05'])).toBe(false);
  });

  it('o texto do lembrete pede foto, áudio ou texto e a refeição, sem cardápio nem número', () => {
    const texts = ['08:00', '12:00', '19:00', '21:30'].map((at) => logReminderMessage(at, 'Ana'));
    expect(texts[0]).toMatch(/^Bom dia, Ana! Lembrete do dia: registre/);
    expect(texts[1]).toMatch(/^Ana, não esquece de registrar/);
    expect(texts[2]).toMatch(/^Boa noite, Ana! Já registrou/);
    expect(texts[3]).toMatch(/^Ana, antes de fechar o dia/);
    for (const text of texts) {
      expect(text).toMatch(/foto, áudio ou texto/);
      expect(text).toMatch(/qual refeição/);
      expect(text).not.toMatch(/\d|—/);
    }
    expect(logReminderMessage('08:00', null)).toMatch(/^Bom dia! /);
    expect(logReminderMessage('12:00', null)).toMatch(/^Não esquece de registrar/);
    expect(logReminderMessage('19:00', null)).toMatch(/^Boa noite! /);
    expect(logReminderMessage('21:30', null)).toMatch(/^Antes de fechar o dia/);
  });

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

  it('dias sem registro contam de ontem para trás, a partir do início do plano', () => {
    const logged = new Set(['2026-11-01', '2026-11-02']);
    expect(gapDaysOf(logged, '2026-11-05', '2026-10-20')).toBe(2);
    expect(gapDaysOf(new Set(), '2026-11-05', '2026-11-03')).toBe(2);
    expect(gapDaysOf(new Set(['2026-11-04']), '2026-11-05', '2026-10-20')).toBe(0);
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
