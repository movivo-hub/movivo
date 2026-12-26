import { describe, expect, it } from 'vitest';

import { hybridRules } from './params';
import { planWeek, type WeekInput, type WeekOccurrence } from './week-planner';

const EVERY_DAY = Object.fromEntries(
  ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((day) => [
    day,
    [{ slot: 'MORNING', maxMinutes: 60 }],
  ]),
) as WeekInput['windows'];

const lower = (key: string, over: Partial<WeekOccurrence> = {}): WeekOccurrence => ({
  planSessionKey: key,
  occurrence: 1,
  priority: 'IMPORTANT',
  minutes: 50,
  intense: true,
  strength: true,
  intenseRun: false,
  heavyLower: true,
  lowerGroups: ['quadríceps'],
  ...over,
});
const upper = (key: string, over: Partial<WeekOccurrence> = {}): WeekOccurrence =>
  lower(key, { heavyLower: false, lowerGroups: [], ...over });

const week = (occurrences: WeekOccurrence[], over: Partial<WeekInput> = {}) =>
  planWeek({
    weekStart: '2026-12-21',
    notBefore: '2026-12-23',
    windows: EVERY_DAY,
    occurrences,
    rules: hybridRules({}),
    minEasyDaysBetweenIntense: 1,
    modalities: ['STRENGTH'],
    proportional: true,
    ...over,
  });

const FOUR = [lower('PERNA_A'), upper('SUPERIOR_A'), lower('PERNA_B'), upper('SUPERIOR_B')];
const datesOf = (plan: ReturnType<typeof week>) => plan.assignments.map((a) => a.date);

describe('plano que começa no meio da semana', () => {
  it('põe só a parte das sessões que cabe nos dias que restam', () => {
    const plan = week(FOUR, { notBefore: '2026-12-24' });
    expect(plan.assignments).toHaveLength(2);
    expect(plan.dropped).toHaveLength(2);
    expect(plan.dropped[0]?.reason).toContain('a semana já começou');
  });

  it('desconta o que já foi treinado na semana e respeita a perna de ontem', () => {
    const plan = week([
      upper('ANTIGA_1', { fixedOn: '2026-12-21', done: true }),
      lower('ANTIGA_2', { fixedOn: '2026-12-22', done: true }),
      ...FOUR,
    ]);
    expect(plan.assignments).toHaveLength(2);
    expect(plan.assignments.map((a) => a.planSessionKey)).not.toContain('ANTIGA_2');
    const leg = plan.assignments.find((a) => a.planSessionKey.startsWith('PERNA'));
    expect(leg === undefined || leg.date > '2026-12-23').toBe(true);
  });

  it('quem já treinou tudo o que o plano novo pede descansa até segunda', () => {
    const plan = week([
      upper('ANTIGA_1', { fixedOn: '2026-12-21', done: true }),
      lower('ANTIGA_2', { fixedOn: '2026-12-22', done: true }),
      upper('NOVA_1'),
      lower('NOVA_2'),
    ]);
    expect(plan.assignments).toEqual([]);
  });

  it('não junta pernas em dias seguidos para compensar a semana curta', () => {
    const plan = week([lower('PERNA_A'), lower('PERNA_B'), lower('PERNA_C')], {
      notBefore: '2026-12-26',
    });
    expect(plan.assignments).toHaveLength(1);
    expect(plan.relaxedSpacing).toBe(false);
  });

  it('esporte com dia fixo entra sem gastar o espaço das outras sessões', () => {
    const plan = week([...FOUR, lower('FUTEBOL', { fixedOn: '2026-12-26', strength: false })], {
      notBefore: '2026-12-24',
    });
    expect(plan.assignments.map((a) => a.planSessionKey)).toContain('FUTEBOL');
    expect(plan.assignments).toHaveLength(3);
  });

  it('na semana cheia, o treino de domingo só afasta a perna de segunda', () => {
    const plan = week([lower('ANTIGA', { fixedOn: '2026-12-20', done: true }), ...FOUR], {
      notBefore: '2026-12-21',
      rules: { ...hybridRules({}), minRestDaysPerWeek: 3 },
    });
    expect(plan.assignments).toHaveLength(4);
    expect(
      plan.assignments.find((a) => a.date === '2026-12-21')?.planSessionKey ?? 'SUPERIOR',
    ).toContain('SUPERIOR');
  });

  it('quem reorganiza a própria semana continua podendo encaixar tudo', () => {
    const plan = week(FOUR, { notBefore: '2026-12-24', proportional: false });
    expect(datesOf(plan)).toEqual(['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27']);
  });
});
