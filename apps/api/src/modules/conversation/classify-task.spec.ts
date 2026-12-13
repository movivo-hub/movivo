import { describe, expect, it } from 'vitest';

import { classifyCases, classifyTask, type ClassifyOutput } from './tasks';

const base: ClassifyOutput = {
  intent: 'MEAL_TIMING',
  availableWeekdays: null,
  scope: 'UNSPECIFIED',
  minutesAvailable: null,
  exerciseMention: null,
  swapReason: null,
  confidence: 'HIGH',
};

async function violationsOf(output: ClassifyOutput) {
  const input = { message: 'vou almoçar às 17h', todayWeekday: 'SUN' as const };
  const all = await Promise.all(
    classifyTask.validators.map((validator) => validator(input, output, {} as never)),
  );
  return all.flat();
}

describe('conversation.classify_inbound · data de início e horário de refeição', () => {
  it('aviso de horário de refeição precisa da refeição e do horário', async () => {
    expect(await violationsOf({ ...base, mealSlot: 'LUNCH' })).toEqual([
      { path: 'mealTime', message: 'informe a refeição e o horário (HH:MM)' },
    ]);
    expect(await violationsOf({ ...base, mealTime: '17:00' })).toHaveLength(1);
    expect(await violationsOf({ ...base, mealSlot: 'LUNCH', mealTime: '17:00' })).toEqual([]);
  });

  it('o horário só vale no formato de 24 horas', () => {
    const parse = (mealTime: string) =>
      classifyTask.output.safeParse({ ...base, mealSlot: 'LUNCH', mealTime }).success;
    expect(parse('17:00')).toBe(true);
    expect(parse('23:59')).toBe(true);
    expect(parse('24:00')).toBe(false);
    expect(parse('5pm')).toBe(false);
  });

  it('as instruções separam data de início, horário de refeição e resposta citada', () => {
    expect(classifyTask.instructions).toMatch(/START_DATE: conta QUANDO vai começar/);
    expect(classifyTask.instructions).toMatch(/MEAL_TIMING: avisa que HOJE/);
    expect(classifyTask.instructions).toMatch(/conversation\.replyingTo/);
    expect(classifyCases.map((c) => c.id)).toEqual(
      expect.arrayContaining(['data-de-inicio', 'refeicao-em-outro-horario']),
    );
  });
});
