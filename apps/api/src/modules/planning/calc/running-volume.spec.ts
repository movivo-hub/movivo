import { describe, expect, it } from 'vitest';

import { currentWeeklyKm } from './running-volume';

const TODAY = '2026-12-23';

describe('volume semanal de corrida de hoje', () => {
  it('sem corrida registrada, vale o que ele declarou', () => {
    expect(currentWeeklyKm([], 12, TODAY)).toBe(12);
    expect(currentWeeklyKm([], null, TODAY)).toBeNull();
    expect(currentWeeklyKm([{ date: '2026-11-20', km: 10 }], 12, TODAY)).toBe(12);
    expect(currentWeeklyKm([{ date: '2026-12-24', km: 10 }], 12, TODAY)).toBe(12);
  });

  it('com três semanas seguidas de corrida, vale o que ele correu', () => {
    const runs = [
      { date: '2026-12-22', km: 9 },
      { date: '2026-12-20', km: 9 },
      { date: '2026-12-13', km: 16 },
      { date: '2026-12-05', km: 14 },
    ];
    expect(currentWeeklyKm(runs, 8, TODAY)).toBe(16);
    expect(currentWeeklyKm(runs, 40, TODAY)).toBe(16);
  });

  it('com registro incompleto, nunca fica abaixo do que ele declarou', () => {
    expect(currentWeeklyKm([{ date: '2026-12-22', km: 5 }], 20, TODAY)).toBe(20);
    expect(currentWeeklyKm([{ date: '2026-12-22', km: 5 }], null, TODAY)).toBe(5);
    expect(
      currentWeeklyKm(
        [
          { date: '2026-12-22', km: 12 },
          { date: '2026-12-12', km: 12 },
        ],
        8,
        TODAY,
      ),
    ).toBe(12);
  });
});
