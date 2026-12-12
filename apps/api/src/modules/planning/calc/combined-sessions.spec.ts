import { describe, expect, it } from 'vitest';

import { combineOccurrences, mergeOccurrences, sharesSession } from './combined-sessions';
import type { HybridRules } from './params';
import { planWeek, type WeekOccurrence } from './week-planner';

const occ = (over: Partial<WeekOccurrence> & { planSessionKey: string }): WeekOccurrence => ({
  occurrence: 1,
  priority: 'IMPORTANT',
  minutes: 30,
  intense: false,
  heavyLower: false,
  lowerGroups: [],
  intenseRun: false,
  strength: false,
  ...over,
});

const strength = (key: string, over: Partial<WeekOccurrence> = {}) =>
  occ({ planSessionKey: key, strength: true, intense: true, ...over });
const easyRun = (key: string, over: Partial<WeekOccurrence> = {}) =>
  occ({ planSessionKey: key, minutes: 20, priority: 'COMPLEMENTARY', ...over });

const rules: HybridRules = {
  hoursBetweenHeavyLowerAndIntenseRun: 24,
  allowTwoSessionsSameDay: false,
  minRestDaysPerWeek: 1,
  acuteChronicMax: null,
  weeklyLoadIncreaseMaxPct: null,
};

describe('sessão combinada: duas sessões na mesma janela', () => {
  it('a unidade soma o tempo, fica com a prioridade maior e herda a carga das duas', () => {
    const unit = mergeOccurrences(
      strength('FORCA', {
        minutes: 35,
        priority: 'KEY',
        heavyLower: true,
        lowerGroups: ['glúteo'],
      }),
      easyRun('LEVE', { lowerGroups: ['quadríceps'] }),
    );
    expect(unit).toMatchObject({
      planSessionKey: 'FORCA',
      priority: 'KEY',
      minutes: 55,
      heavyLower: true,
      lowerGroups: ['glúteo', 'quadríceps'],
      intense: true,
      strength: true,
      members: [
        { planSessionKey: 'FORCA', occurrence: 1 },
        { planSessionKey: 'LEVE', occurrence: 1 },
      ],
    });
    expect(mergeOccurrences(easyRun('LEVE'), strength('FORCA', { priority: 'KEY' })).priority).toBe(
      'KEY',
    );
  });

  it('corrida intensa na unidade conta como intensa fora da musculação', () => {
    const unit = mergeOccurrences(
      strength('FORCA'),
      occ({ planSessionKey: 'TIRO', intense: true, intenseRun: true }),
    );
    expect(unit.strength).toBe(false);
    expect(unit.intenseRun).toBe(true);
  });

  it('inferiores pesados sem grupos conhecidos deixam a unidade sem grupos (conta como todos)', () => {
    const unit = mergeOccurrences(
      strength('FORCA', { heavyLower: true, lowerGroups: null }),
      easyRun('LEVE'),
    );
    expect(unit.lowerGroups).toBeNull();
  });

  it('forma até a frequência pedida, só com ocorrências livres, e ignora chaves que não existem', () => {
    const units = combineOccurrences(
      [
        strength('FORCA', { occurrence: 1 }),
        strength('FORCA', { occurrence: 2 }),
        strength('FORCA', { occurrence: 3, fixedOn: '2026-11-04' }),
        easyRun('LEVE', { occurrence: 1 }),
        easyRun('LEVE', { occurrence: 2 }),
      ],
      [
        { keys: ['FORCA', 'LEVE'], weeklyFrequency: 1 },
        { keys: ['FORCA', 'SUMIU'], weeklyFrequency: 2 },
      ],
    );
    expect(units.map((u) => u.members.map((m) => `${m.planSessionKey}${m.occurrence}`))).toEqual([
      ['FORCA1', 'LEVE1'],
      ['FORCA2'],
      ['FORCA3'],
      ['LEVE2'],
    ]);
  });

  it('sem combinações, cada ocorrência é a própria unidade', () => {
    const units = combineOccurrences([strength('FORCA')]);
    expect(units).toHaveLength(1);
    expect(units[0]?.members).toEqual([{ planSessionKey: 'FORCA', occurrence: 1 }]);
  });

  it('duas unidades com a mesma sessão em qualquer posição são a mesma sessão', () => {
    const [pair] = combineOccurrences(
      [strength('FORCA'), easyRun('LEVE')],
      [{ keys: ['FORCA', 'LEVE'], weeklyFrequency: 1 }],
    );
    const [alone] = combineOccurrences([easyRun('LEVE', { occurrence: 2 })]);
    const [other] = combineOccurrences([strength('OUTRA')]);
    expect(pair && alone && sharesSession(pair, alone)).toBe(true);
    expect(pair && other && sharesSession(pair, other)).toBe(false);
  });
});

describe('agenda com sessão combinada', () => {
  const window = (maxMinutes: number) => [{ slot: 'MORNING' as const, maxMinutes }];
  const week = (maxMinutes: number, days: readonly string[]) =>
    planWeek({
      weekStart: '2026-11-02',
      notBefore: '2026-11-02',
      windows: Object.fromEntries(days.map((d) => [d, window(maxMinutes)])),
      occurrences: [strength('FORCA', { minutes: 35 }), easyRun('LEVE')],
      rules,
      minEasyDaysBetweenIntense: 1,
      modalities: ['STRENGTH', 'RUNNING'],
      combinations: [{ keys: ['FORCA', 'LEVE'], weeklyFrequency: 1 }],
    });

  it('as duas entram no mesmo dia e na mesma janela, força primeiro', () => {
    const plan = week(60, ['MON']);
    expect(plan.dropped).toEqual([]);
    expect(plan.assignments).toEqual([
      { planSessionKey: 'FORCA', occurrence: 1, date: '2026-11-02', slot: 'MORNING' },
      { planSessionKey: 'LEVE', occurrence: 1, date: '2026-11-02', slot: 'MORNING' },
    ]);
  });

  it('se a soma não cabe na janela, as duas ficam de fora juntas', () => {
    const plan = week(45, ['MON']);
    expect(plan.assignments).toEqual([]);
    expect(plan.dropped.map((d) => d.planSessionKey)).toEqual(['FORCA', 'LEVE']);
  });
});
