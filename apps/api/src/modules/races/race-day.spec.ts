import { describe, expect, it } from 'vitest';

import type { DailyTargets } from '@movivo/shared';

import { fallbackProtocol } from './fueling-fallback';
import { DEFAULT_RACE_FUELING_RULES, fuelingLimits } from './fueling-limits';
import { adjustDayTargets, raceDaysOf, targetsForDay } from './race-day';

const training: DailyTargets = {
  energyKcal: { min: 2_400, max: 2_600 },
  proteinG: 140,
  carbsG: 300,
  fatG: 70,
  fiberG: 30,
  waterMl: 3_000,
};
const rest: DailyTargets = { ...training, energyKcal: { min: 2_100, max: 2_300 }, carbsG: 230 };

const limits = fuelingLimits({
  rules: DEFAULT_RACE_FUELING_RULES,
  raceKind: 'ROAD_RUN',
  expectedMinutes: 160,
  bodyMassKg: 70,
  climate: 'MILD',
  daysUntilRace: 90,
  sweatRateMlPerHour: null,
  clinical: false,
});
const protocol = fallbackProtocol(limits, 'FINAL', null);

describe('protocolo da prova nas metas do dia', () => {
  const days = raceDaysOf({
    from: '2027-06-05',
    to: '2027-06-13',
    raceDate: '2027-06-13',
    limits,
    protocol,
    trials: [{ date: '2027-06-05', carbGPerHour: 40, fluidMlPerHour: 500, minutes: 90 }],
  });

  it('marca os dias de supercompensação, o teste no treino e a prova', () => {
    expect(days.get('2027-06-11')?.kind).toBe('CARB_LOADING');
    expect(days.get('2027-06-12')?.kind).toBe('CARB_LOADING');
    expect(days.get('2027-06-05')?.kind).toBe('TRIAL');
    expect(days.get('2027-06-13')?.kind).toBe('RACE_DAY');
    expect(days.has('2027-06-08')).toBe(false);
  });

  it('supercompensação: carboidrato por kg, calorias acompanham, menos fibra', () => {
    const adjusted = adjustDayTargets(rest, days.get('2027-06-12') ?? null);
    expect(adjusted.carbsG).toBe(770);
    expect(adjusted.energyKcal.min).toBe(2_100 + (770 - 230) * 4);
    expect(adjusted.fiberG).toBeLessThan(rest.fiberG);
  });

  it('teste no treino: soma o carboidrato e o líquido do teste à meta de dia de treino', () => {
    const adjusted = targetsForDay(
      { trainingDay: training, restDay: rest },
      'REST',
      days.get('2027-06-05') ?? null,
    );
    expect(adjusted.carbsG).toBe(300 + 60);
    expect(adjusted.waterMl).toBe(3_000 + 750);
  });

  it('dia comum: meta do plano, sem mudança', () => {
    expect(targetsForDay({ trainingDay: training, restDay: rest }, 'REST', null)).toBe(rest);
  });
});
