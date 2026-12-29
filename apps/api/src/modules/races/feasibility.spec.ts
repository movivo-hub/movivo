import { describe, expect, it } from 'vitest';

import { assessRace, distanceDemand, minWeeksFor, type FeasibilityInput } from './feasibility';

const NOW = new Date('2026-11-30T12:00:00Z');
const TODAY = '2026-11-30';

function runs(weeks: number, perWeek: { meters: number; seconds: number }[]) {
  const out: FeasibilityInput['runs'][number][] = [];
  for (let week = 0; week < weeks; week += 1) {
    perWeek.forEach((run, i) => {
      const date = new Date(Date.parse(`${TODAY}T00:00:00Z`) - (week * 7 + i + 1) * 86_400_000);
      out.push({ date: date.toISOString().slice(0, 10), ...run });
    });
  }
  return out;
}

function input(overrides: Partial<FeasibilityInput> & { race: FeasibilityInput['race'] }) {
  return {
    today: TODAY,
    athlete: { ageYears: 34, level: 'BEGINNER', declaredWeeklyKm: null, bodyMassKg: 70 },
    references: [],
    runs: [],
    risks: { activePainOrInjury: false, blockingSignal: false },
    weeklyIncreaseMaxPct: 10,
    ...overrides,
  } satisfies FeasibilityInput;
}

describe('assessRace', () => {
  it('meia em 2h58 querendo 1h30 em ~28 semanas: incompatível, meta realista e sem prometer a declarada', () => {
    const assessment = assessRace(
      input({
        race: {
          kind: 'ROAD_RUN',
          date: '2027-06-13',
          distanceMeters: 21_097,
          goalType: 'TIME',
          declaredTargetSeconds: 90 * 60,
        },
        references: [
          {
            distanceMeters: 21_097,
            seconds: 2 * 3600 + 58 * 60,
            on: '2026-10-20',
            source: 'DECLARED',
          },
        ],
        runs: runs(6, [
          { meters: 6_000, seconds: 6 * 470 },
          { meters: 6_000, seconds: 6 * 470 },
          { meters: 12_000, seconds: 12 * 500 },
        ]),
      }),
      NOW,
    );
    expect(assessment.classification).toBe('INCOMPATIBLE');
    expect(assessment.recommendedGoal).toBe('TIME');
    expect(assessment.recommendedTargetSeconds).not.toBeNull();
    const range = assessment.projectedRange;
    expect(range).not.toBeNull();
    expect(assessment.recommendedTargetSeconds ?? 0).toBeGreaterThanOrEqual(
      range?.fastSeconds ?? 0,
    );
    expect(assessment.recommendedTargetSeconds ?? 0).toBeGreaterThan(2 * 3600 + 20 * 60);
    expect(assessment.alternatives.map((a) => a.kind)).toContain('ADJUSTED_TIME');
    expect(assessment.reasons.join(' ')).toMatch(/mais rápida que o melhor cenário/);
  });

  it('5 km a 7:30/km querendo 19 min em 12 semanas: incompatível; o plano usa a faixa realista', () => {
    const assessment = assessRace(
      input({
        race: {
          kind: 'ROAD_RUN',
          date: '2027-02-22',
          distanceMeters: 5_000,
          goalType: 'TIME',
          declaredTargetSeconds: 19 * 60,
        },
        references: [
          { distanceMeters: 5_000, seconds: 37 * 60 + 30, on: '2026-11-20', source: 'DECLARED' },
        ],
        runs: runs(6, [
          { meters: 5_000, seconds: 5 * 460 },
          { meters: 5_000, seconds: 5 * 460 },
          { meters: 6_000, seconds: 6 * 480 },
        ]),
      }),
      NOW,
    );
    expect(assessment.readiness).toBe('READY');
    expect(assessment.classification).toBe('INCOMPATIBLE');
    expect(assessment.recommendedTargetSeconds ?? 0).toBeGreaterThan(30 * 60);
  });

  it('meta dentro da faixa plausível é mantida como está', () => {
    const assessment = assessRace(
      input({
        athlete: { ageYears: 30, level: 'INTERMEDIATE', declaredWeeklyKm: null, bodyMassKg: 68 },
        race: {
          kind: 'ROAD_RUN',
          date: '2027-03-28',
          distanceMeters: 10_000,
          goalType: 'TIME',
          declaredTargetSeconds: 50 * 60,
        },
        references: [
          { distanceMeters: 10_000, seconds: 51 * 60, on: '2026-11-15', source: 'RACE_RESULT' },
        ],
        runs: runs(8, [
          { meters: 8_000, seconds: 8 * 330 },
          { meters: 7_000, seconds: 7 * 320 },
          { meters: 14_000, seconds: 14 * 345 },
        ]),
      }),
      NOW,
    );
    expect(['PROBABLE', 'POSSIBLE']).toContain(assessment.classification);
    expect(assessment.recommendedTargetSeconds).toBe(50 * 60);
    expect(assessment.confidence).toBe('HIGH');
  });

  it('maratona em 6 semanas sem base: prazo inseguro, meta vira completar e há alternativas', () => {
    const assessment = assessRace(
      input({
        athlete: { ageYears: 28, level: 'BEGINNER', declaredWeeklyKm: 5, bodyMassKg: 80 },
        race: {
          kind: 'ROAD_RUN',
          date: '2027-01-11',
          distanceMeters: 42_195,
          goalType: 'TIME',
          declaredTargetSeconds: 4 * 3600,
        },
      }),
      NOW,
    );
    expect(assessment.readiness).toBe('UNSAFE');
    expect(assessment.classification).toBe('INCOMPATIBLE');
    expect(assessment.recommendedGoal).toBe('FINISH');
    expect(assessment.recommendedTargetSeconds).toBeNull();
    const kinds = assessment.alternatives.map((a) => a.kind);
    expect(kinds).toContain('LATER_DATE');
    expect(kinds).toContain('SHORTER_DISTANCE');
    expect(assessment.minWeeksSafe).toBeGreaterThan(assessment.weeksAvailable);
  });

  it('sem marca recente: pede o teste de calibração e não arrisca classificar a meta de tempo', () => {
    const assessment = assessRace(
      input({
        athlete: { ageYears: 40, level: 'INTERMEDIATE', declaredWeeklyKm: 20, bodyMassKg: null },
        race: {
          kind: 'ROAD_RUN',
          date: '2027-04-18',
          distanceMeters: 10_000,
          goalType: 'TIME',
          declaredTargetSeconds: 55 * 60,
        },
      }),
      NOW,
    );
    expect(assessment.classification).toBe('UNKNOWN');
    expect(assessment.recommendedGoal).toBe('FINISH');
    const gaps = assessment.gaps.map((g) => g.key);
    expect(gaps).toContain('RECENT_PERFORMANCE');
    expect(gaps).toContain('BODY_WEIGHT');
    expect(assessment.gaps.find((g) => g.key === 'RECENT_PERFORMANCE')?.collectBy).toBe(
      'TEST_SESSION',
    );
  });

  it('dor ativa tira o cenário otimista: a faixa projetada encolhe', () => {
    const base = input({
      race: {
        kind: 'ROAD_RUN',
        date: '2027-05-02',
        distanceMeters: 10_000,
        goalType: 'FINISH',
      },
      references: [
        { distanceMeters: 5_000, seconds: 30 * 60, on: '2026-11-10', source: 'DECLARED' },
      ],
      runs: runs(6, [
        { meters: 5_000, seconds: 5 * 380 },
        { meters: 7_000, seconds: 7 * 400 },
      ]),
    });
    const healthy = assessRace(base, NOW);
    const hurt = assessRace(
      { ...base, risks: { activePainOrInjury: true, blockingSignal: false } },
      NOW,
    );
    expect(hurt.projectedRange?.fastSeconds ?? 0).toBeGreaterThan(
      healthy.projectedRange?.fastSeconds ?? 0,
    );
    expect(hurt.risks).toContain('ACTIVE_PAIN_OR_INJURY');
  });
});

describe('de onde parte o volume', () => {
  const race = {
    kind: 'ROAD_RUN' as const,
    date: '2027-02-22',
    distanceMeters: 10_000,
    goalType: 'FINISH' as const,
  };
  const athlete = {
    ageYears: 30,
    level: 'BEGINNER' as const,
    declaredWeeklyKm: 18,
    bodyMassKg: 70,
  };

  it('aluno novo, com um treino registrado, não perde a base que declarou nem parece irregular', () => {
    const assessment = assessRace(
      input({ race, athlete, runs: runs(1, [{ meters: 5_000, seconds: 1_750 }]) }),
      NOW,
    );
    expect(assessment.volume.currentWeeklyKm).toBe(18);
    expect(assessment.risks).not.toContain('LOW_CONSISTENCY');
    expect(assessment.basis).toMatchObject({ weeklyKm: 18, longestRunKm: 5 });
  });

  it('com três semanas de corrida, vale o que ele vem correndo', () => {
    const assessment = assessRace(
      input({
        race,
        athlete,
        runs: runs(3, [
          { meters: 8_000, seconds: 2_800 },
          { meters: 12_000, seconds: 4_300 },
          { meters: 6_000, seconds: 2_050 },
        ]),
      }),
      NOW,
    );
    expect(assessment.volume.currentWeeklyKm).toBe(26);
    expect(assessment.readiness).toBe('READY');
  });

  it('quem corre há mais de um mês e falta semanas aparece como irregular', () => {
    const [recent] = runs(1, [{ meters: 6_000, seconds: 2_100 }]);
    const old = { date: '2026-10-20', meters: 6_000, seconds: 2_100 };
    const assessment = assessRace(input({ race, athlete, runs: recent ? [recent, old] : [] }), NOW);
    expect(assessment.risks).toContain('LOW_CONSISTENCY');
  });
});

describe('volume que a distância pede', () => {
  it('cresce com a distância e o prazo mínimo a partir do zero é maior para a maratona', () => {
    expect(distanceDemand(10_000).peakKm).toBeGreaterThan(distanceDemand(5_000).peakKm);
    expect(distanceDemand(21_097).longKm).toBe(18);
    expect(minWeeksFor(42_195, 0, 0, 10, 2)).toBeGreaterThan(minWeeksFor(10_000, 0, 0, 10, 2));
  });
});
