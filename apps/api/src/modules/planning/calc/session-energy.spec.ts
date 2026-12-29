import { describe, expect, it } from 'vitest';

import type { PlanSession, RunningSegment, SessionContent } from '@movivo/shared';

import { sessionKcal, sessionKm, trainingDayExtraKcal, trainingDaysOf } from './session-energy';

const KG = 80;

const session = (content: Partial<SessionContent>, overrides: Partial<PlanSession> = {}) =>
  ({
    key: 'A',
    weeklyFrequency: 1,
    estimatedMinutes: 60,
    estimatedRpe: 8,
    content,
    ...overrides,
  }) as PlanSession;

const strength = (overrides?: Partial<PlanSession>) =>
  session({ modality: 'STRENGTH', focus: 'Superiores', exercises: [] }, overrides);

const run = (...segments: Partial<RunningSegment>[]) =>
  session({
    modality: 'RUNNING',
    kind: 'EASY',
    terrain: 'ANY',
    segments: segments.map((segment) => ({
      type: 'STEADY',
      target: { by: 'ZONE', zone: 'Z2' },
      ...segment,
    })) as RunningSegment[],
  });

describe('gasto de uma sessão além do que o dia já teria', () => {
  it('musculação desconta as pausas entre as séries: uma hora forte não vira uma hora correndo', () => {
    expect(sessionKcal(strength(), KG)).toBeCloseTo(296);
    expect(sessionKcal(session({ modality: 'HYROX' }), KG)).toBeCloseTo(648);
  });

  it('yoga e pilates gastam como musculação; os outros esportes, como esforço contínuo', () => {
    const sport = (name: string) =>
      session({ modality: 'EXTERNAL_SPORT', sport: name } as Partial<SessionContent>, {
        estimatedRpe: 4,
      });
    expect(sessionKcal(sport('YOGA_PILATES'), KG)).toBeCloseTo(136);
    expect(sessionKcal(sport('CYCLING'), KG)).toBeCloseTo(392);
  });

  it('corrida conta pela distância, somando as repetições', () => {
    expect(
      sessionKcal(
        run({ distanceMeters: 2_000 }, { type: 'WORK', repeat: 6, distanceMeters: 800 }),
        KG,
      ),
    ).toBeCloseTo(544);
  });

  it('corrida por tempo vira distância pelo ritmo de referência ou pelo ritmo pedido', () => {
    const secondsPerKm = { min: 340, max: 380 };
    expect(
      sessionKcal(
        run({ durationSeconds: 3_600, paceReference: { secondsPerKm, treadmill: false } }),
        KG,
      ),
    ).toBeCloseTo(800);
    expect(
      sessionKcal(run({ durationSeconds: 1_800, target: { by: 'PACE', secondsPerKm } }), KG),
    ).toBeCloseTo(400);
  });

  it('corrida por tempo sem ritmo conhecido usa o esforço', () => {
    expect(sessionKcal({ ...run({ durationSeconds: 3_600 }), estimatedRpe: 4 }, KG)).toBeCloseTo(
      392,
    );
  });

  it('os quilômetros da sessão somam os trechos com distância conhecida', () => {
    const secondsPerKm = { min: 340, max: 380 };
    const { content } = run(
      { distanceMeters: 2_000 },
      { type: 'WORK', repeat: 6, distanceMeters: 800 },
      { durationSeconds: 1_800, target: { by: 'PACE', secondsPerKm } },
      { durationSeconds: 600 },
    );
    expect(sessionKm(content)).toBe(11.8);
    expect(sessionKm(strength().content)).toBe(0);
  });

  it('sessão de recuperação muito leve nunca gasta menos do que o descanso', () => {
    expect(sessionKcal(strength({ estimatedRpe: 0 }), KG)).toBe(0);
  });
});

describe('dias de treino da semana', () => {
  it('sessões soltas contam um dia cada, até sete', () => {
    expect(trainingDaysOf({ sessions: [strength({ weeklyFrequency: 4 })] })).toBe(4);
    expect(
      trainingDaysOf({
        sessions: [strength({ weeklyFrequency: 5 }), strength({ key: 'B', weeklyFrequency: 5 })],
      }),
    ).toBe(7);
  });

  it('duas sessões marcadas no mesmo dia são um dia só', () => {
    expect(
      trainingDaysOf({
        sessions: [
          strength({ weeklyFrequency: 2, weekdays: ['MON', 'WED'] }),
          strength({ key: 'B', weeklyFrequency: 2, weekdays: ['WED', 'FRI'] }),
        ],
      }),
    ).toBe(3);
  });

  it('sessões combinadas dividem o dia, com ou sem dia marcado', () => {
    const loose = [strength({ weeklyFrequency: 3 }), strength({ key: 'B', weeklyFrequency: 3 })];
    const combinations = [{ keys: ['A', 'B'] as [string, string], weeklyFrequency: 2 }];
    expect(trainingDaysOf({ sessions: loose, combinations })).toBe(4);
    const fixed = [
      strength({ weeklyFrequency: 2, weekdays: ['MON', 'WED'] }),
      strength({ key: 'B', weeklyFrequency: 2, weekdays: ['MON', 'WED'] }),
    ];
    expect(trainingDaysOf({ sessions: fixed, combinations })).toBe(2);
  });
});

describe('gasto extra do dia de treino', () => {
  it('divide o gasto da semana pelos dias em que o aluno treina', () => {
    const sessions = [
      strength({ weeklyFrequency: 2, weekdays: ['MON', 'WED'] }),
      { ...run({ distanceMeters: 5_000 }), key: 'B', weekdays: ['MON' as const] },
    ];
    expect(trainingDayExtraKcal({ sessions }, KG)).toBe(496);
  });

  it('semana sem treino não soma nada', () => {
    expect(trainingDayExtraKcal({ sessions: [] }, KG)).toBe(0);
  });
});
