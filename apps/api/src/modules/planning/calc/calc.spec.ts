import { describe, expect, it } from 'vitest';

import type { PlanSession } from '@movivo/shared';

import {
  basalMetabolicRate,
  dayBounds,
  energyRangeFor,
  estimateExpenditure,
  learnedEnergyWithin,
  minIntakeForWeeklyLoss,
  proteinGoalKey,
  referenceWeightKg,
  weeklyLossPct,
  weightOutlook,
} from './energy';
import { isHeavyLower, isIntense, loadedLowerGroups, srpe, weeklyLoad } from './load';
import {
  hybridRules,
  nutritionRules,
  rulesLevel,
  runningRules,
  strengthRules,
  type HybridRules,
} from './params';
import { mondayOf, planWeek, type WeekOccurrence } from './week-planner';

const NUTRITION = {
  protein: { gPerKgByGoal: { FAT_LOSS: { gPerKg: { min: 1.8, max: 2.4 } } } },
  energy: {
    estimationMethod: 'MIFFLIN_ST_JEOR',
    deficitPct: { min: 15, max: 20 },
    surplusPct: { min: 5, max: 10 },
    recompositionDeficitPct: { min: 5, max: 10 },
    energyFloorKcal: { FEMALE: { kcal: 1300 }, MALE: { kcal: 1600 } },
  },
  micro: { fatMinGPerKg: 0.7, fiberGPer1000Kcal: 14, waterMlPerKg: 35 },
};

function session(overrides: Partial<PlanSession> & Pick<PlanSession, 'content'>): PlanSession {
  return {
    key: 'S1',
    title: 'Sessão',
    purpose: 'teste',
    priority: 'IMPORTANT',
    weeklyFrequency: 1,
    estimatedMinutes: 60,
    estimatedRpe: 6,
    ...overrides,
  } as PlanSession;
}

const STRENGTH_LOWER = {
  modality: 'STRENGTH',
  focus: 'Inferiores — quadríceps',
  exercises: [],
} as unknown as PlanSession['content'];
const INTERVALS = {
  modality: 'RUNNING',
  kind: 'INTERVALS',
  segments: [],
  terrain: 'ANY',
} as unknown as PlanSession['content'];

describe('params', () => {
  it('lê tabelas por nível e faixas', () => {
    const rules = strengthRules(
      {
        volume: { weeklySets: { INTERMEDIATE: { sets: { min: 10, max: 16 } } } },
        structure: { maxExercisesPerSession: 7 },
      },
      'INTERMEDIATE',
    );
    expect(rules.weeklySetsPerMuscle).toEqual({ min: 10, max: 16 });
    expect(rules.maxExercisesPerSession).toBe(7);
    expect(rules.deloadEveryWeeks).toBeNull();
  });

  it('lê a duração do bloco de cada fase de forma independente', () => {
    const rules = strengthRules(
      {
        periodization: {
          blockWeeksByPhase: {
            ADAPTATION: { weeks: { min: 3, max: 4 } },
            HYPERTROPHY: { weeks: { min: 6, max: 8 } },
            STRENGTH: { weeks: { min: 4, max: 5 } },
            DELOAD: { weeks: { min: 1, max: 1 } },
          },
        },
      },
      'INTERMEDIATE',
    );
    expect(rules.blockWeeksByPhase).toEqual({
      ADAPTATION: { min: 3, max: 4 },
      HYPERTROPHY: { min: 6, max: 8 },
      STRENGTH: { min: 4, max: 5 },
      DELOAD: { min: 1, max: 1 },
    });
    expect(strengthRules(undefined, 'BEGINNER').blockWeeksByPhase).toEqual({});
  });

  it('campo ausente vira null; sem documento nenhuma regra', () => {
    expect(runningRules(undefined, 'BEGINNER').easySharePct).toBeNull();
    expect(hybridRules(undefined).allowTwoSessionsSameDay).toBe(false);
    expect(nutritionRules(undefined).proteinGPerKg).toEqual({});
  });

  it('NONE e ausência de nível contam como iniciante', () => {
    expect(rulesLevel('NONE')).toBe('BEGINNER');
    expect(rulesLevel(undefined)).toBe('BEGINNER');
    expect(rulesLevel('ADVANCED')).toBe('ADVANCED');
  });
});

describe('energia', () => {
  const body = { sex: 'MALE', ageYears: 30, heightCm: 180, weightKg: 80 } as const;
  const rules = nutritionRules(NUTRITION);

  it('Mifflin-St Jeor confere com o valor de referência', () => {
    expect(basalMetabolicRate(body, 'MIFFLIN_ST_JEOR')).toBe(1780);
  });

  it('Katch-McArdle só vale com % de gordura; sem ele cai em Mifflin', () => {
    expect(basalMetabolicRate(body, 'KATCH_MCARDLE')).toBe(1780);
    expect(basalMetabolicRate({ ...body, bodyFatPercent: 20 }, 'KATCH_MCARDLE')).toBe(
      Math.round(370 + 21.6 * 64),
    );
  });

  it('o dia de treino gasta mais que o de descanso', () => {
    const estimate = estimateExpenditure(
      body,
      { sessions: [session({ content: STRENGTH_LOWER })] },
      rules,
    );
    expect(estimate.trainingDayKcal).toBeGreaterThan(estimate.restDayKcal);
  });

  it('déficit sai abaixo do gasto e respeita o piso do sexo', () => {
    const range = energyRangeFor('DEFICIT', 2_000, rules, 'MALE');
    expect(range).toEqual({ min: 1_600, max: 1_700 });
    expect(energyRangeFor('DEFICIT', 1_500, rules, 'FEMALE').min).toBe(1_300);
  });

  it('superávit e recomposição vão para lados opostos da manutenção', () => {
    expect(energyRangeFor('SURPLUS', 2_000, rules, 'MALE').min).toBeGreaterThan(2_000);
    expect(energyRangeFor('RECOMPOSITION', 2_000, rules, 'MALE').max).toBeLessThan(2_000);
  });

  it('limites do dia trazem proteína por kg e gordura mínima', () => {
    const bounds = dayBounds('DEFICIT', 2_400, body, rules, 'HEALTH');
    expect(bounds.proteinG).toEqual({ min: 144, max: 192 });
    expect(bounds.fatMinG).toBe(56);
    expect(bounds.waterMinMl).toBe(2_800);
  });

  it('sem número na metodologia, o dia fica sem mínimo de gordura e de água', () => {
    const open = { ...rules, fatMinGPerKg: null, waterMlPerKg: null };
    expect(dayBounds('DEFICIT', 2_400, body, open, 'HEALTH')).toMatchObject({
      fatMinG: null,
      waterMinMl: null,
    });
  });

  it('acima de IMC 30 só um quarto do peso a mais conta nas metas por kg', () => {
    const heavy = { ...body, weightKg: 137.2 };
    expect(referenceWeightKg(body)).toBe(80);
    expect(referenceWeightKg(heavy)).toBeCloseTo(107.2);
    const bounds = dayBounds('DEFICIT', 3_000, heavy, rules, 'HEALTH');
    expect(bounds.proteinG).toEqual({ min: 193, max: 257 });
    expect(bounds.fatMinG).toBe(75);
    expect(bounds.waterMinMl).toBe(3_752);
  });

  it('em manutenção a proteína segue o foco do aluno; déficit e superávit têm faixa própria', () => {
    expect(proteinGoalKey('MAINTENANCE', 'HYPERTROPHY')).toBe('HYPERTROPHY');
    expect(proteinGoalKey('PERFORMANCE_FUELING', 'ENDURANCE')).toBe('ENDURANCE');
    expect(proteinGoalKey('MAINTENANCE', 'HEALTH')).toBe('HEALTH');
    expect(proteinGoalKey('DEFICIT', 'HYPERTROPHY')).toBe('FAT_LOSS');
    expect(proteinGoalKey('SURPLUS', 'HEALTH')).toBe('HYPERTROPHY');
    expect(proteinGoalKey('RECOMPOSITION', 'HEALTH')).toBe('RECOMPOSITION');
  });

  it('perda semanal implícita cresce com o déficit', () => {
    const mild = weeklyLossPct(2_400, 2_100, 80);
    const harsh = weeklyLossPct(2_400, 1_600, 80);
    expect(harsh).toBeGreaterThan(mild);
    expect(weeklyLossPct(2_000, 2_200, 80)).toBe(0);
  });

  it('ingestão mínima para não passar da perda semanal máxima', () => {
    const floor = minIntakeForWeeklyLoss(2_600, 80, 1);
    expect(floor).toBe(1_720);
    expect(weeklyLossPct(2_600, floor, 80)).toBeCloseTo(1);
  });

  it('o ajuste aprendido fica em até 15% do gasto do dia sem treino', () => {
    expect(learnedEnergyWithin(-150, 2_000)).toBe(-150);
    expect(learnedEnergyWithin(-900, 2_000)).toBe(-300);
    expect(learnedEnergyWithin(900, 2_000)).toBe(300);
  });

  describe('estimativa de peso em 12 semanas', () => {
    const week = {
      sessions: [session({ content: STRENGTH_LOWER, weeklyFrequency: 4, estimatedRpe: 7 })],
    };
    const spent = estimateExpenditure(body, week, { estimationMethod: 'MIFFLIN_ST_JEOR' });
    const eating = (balance: number) => ({
      trainingDay: {
        energyKcal: {
          min: spent.trainingDayKcal + balance - 50,
          max: spent.trainingDayKcal + balance + 50,
        },
      },
      restDay: {
        energyKcal: {
          min: spent.restDayKcal + balance - 50,
          max: spent.restDayKcal + balance + 50,
        },
      },
    });

    it('déficit vira perda em faixa: da metade ao total do que a conta dá', () => {
      expect(weightOutlook(body, week, eating(-500))).toEqual({
        weeks: 12,
        direction: 'LOSS',
        kg: { min: 2, max: 5 },
      });
    });

    it('superávit vira ganho', () => {
      expect(weightOutlook(body, week, eating(300))).toEqual({
        weeks: 12,
        direction: 'GAIN',
        kg: { min: 1, max: 3 },
      });
    });

    it('comer perto do gasto mantém o peso', () => {
      expect(weightOutlook(body, week, eating(-50))).toEqual({
        weeks: 12,
        direction: 'STEADY',
        kg: null,
      });
    });

    it('o ajuste aprendido com o peso corrige o gasto e não aumenta a promessa', () => {
      const first = weightOutlook(body, week, eating(-500));
      expect(weightOutlook(body, week, { ...eating(-650), energyAdjustmentKcal: -150 })).toEqual(
        first,
      );
      expect(weightOutlook(body, week, eating(-650))).not.toEqual(first);
    });

    it('mais sessões do que dias não passam de sete dias de treino', () => {
      const twiceADay = {
        sessions: ['A', 'B'].map((key) =>
          session({
            key,
            content: STRENGTH_LOWER,
            weeklyFrequency: 7,
            estimatedRpe: 5,
            estimatedMinutes: 30,
          }),
        ),
      };
      const { trainingDayKcal } = estimateExpenditure(body, twiceADay, {
        estimationMethod: 'MIFFLIN_ST_JEOR',
      });
      const plan = {
        trainingDay: { energyKcal: { min: trainingDayKcal - 500, max: trainingDayKcal - 500 } },
        restDay: { energyKcal: { min: 0, max: 0 } },
      };
      expect(weightOutlook(body, twiceADay, plan).kg).toEqual({ min: 2, max: 5 });
    });
  });
});

describe('carga', () => {
  it('sRPE = PSE × minutos', () => {
    expect(srpe(7, 50)).toBe(350);
  });

  it('carga semanal soma frequência × carga e identifica intensas', () => {
    const lower = session({ content: STRENGTH_LOWER, weeklyFrequency: 2 });
    const run = session({ key: 'R1', content: INTERVALS, estimatedRpe: 8, estimatedMinutes: 45 });
    expect(weeklyLoad([lower, run])).toBe(360 * 2 + 360);
    expect(isIntense(run)).toBe(true);
    expect(isIntense(lower)).toBe(false);
    expect(isHeavyLower(lower)).toBe(true);
  });
});

const ex = (exerciseId: string, sets: number) => ({
  exerciseId,
  name: exerciseId,
  sets,
  restSeconds: 90,
  loadStrategy: 'RIR',
});
const strength = (focus: string, exercises: ReturnType<typeof ex>[]) =>
  ({ modality: 'STRENGTH', focus, exercises }) as unknown as PlanSession['content'];
const PULL = strength('Costas, bíceps e deltoide posterior', [
  ex('remada_curvada_barra', 4),
  ex('remada_sentada_maquina', 3),
  ex('crucifixo_invertido_cabo', 3),
]);
const QUADS = strength('Quadríceps', [ex('afundo_barra', 4), ex('leg_press_45_maquina', 4)]);
const GLUTES = strength('Glúteo e posterior', [
  ex('elevacao_pelvica_barra', 4),
  ex('levantamento_terra_romeno_barra', 4),
]);

describe('inferiores pesada pelos exercícios', () => {
  it('"deltoide posterior" não faz do treino de costas um treino de perna', () => {
    expect(isHeavyLower(session({ content: PULL, estimatedRpe: 8 }))).toBe(false);
    expect(loadedLowerGroups(session({ content: PULL, estimatedRpe: 8 }))).toEqual([]);
    const unknown = strength('Costas e deltoide posterior', [ex('nao_existe', 4)]);
    expect(isHeavyLower(session({ content: unknown, estimatedRpe: 8 }))).toBe(false);
  });

  it('lê os grupos de perna carregados da sessão', () => {
    expect(loadedLowerGroups(session({ content: QUADS, estimatedRpe: 8 }))).toEqual(['quadríceps']);
    expect(loadedLowerGroups(session({ content: GLUTES, estimatedRpe: 8 }))?.sort()).toEqual([
      'glúteo',
      'posterior de coxa',
    ]);
    expect(isHeavyLower(session({ content: GLUTES, estimatedRpe: 8 }))).toBe(true);
  });
});

describe('agenda da semana', () => {
  const rules: HybridRules = {
    hoursBetweenHeavyLowerAndIntenseRun: 48,
    allowTwoSessionsSameDay: false,
    minRestDaysPerWeek: 1,
    acuteChronicMax: 1.3,
    weeklyLoadIncreaseMaxPct: 10,
  };
  const everyDay = { minutes: 90 };
  const windows = Object.fromEntries(
    ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((d) => [
      d,
      [{ slot: 'EVENING', maxMinutes: everyDay.minutes }],
    ]),
  ) as never;
  const occ = (over: Partial<WeekOccurrence>): WeekOccurrence => ({
    planSessionKey: 'A',
    occurrence: 1,
    priority: 'IMPORTANT',
    minutes: 60,
    intense: false,
    heavyLower: false,
    intenseRun: false,
    ...over,
  });
  const base = {
    weekStart: '2026-11-02',
    notBefore: '2026-11-02',
    windows,
    rules,
    minEasyDaysBetweenIntense: 1,
    modalities: ['STRENGTH', 'RUNNING'],
  };

  it('empurrar/puxar/pernas 2× cabe em segunda a sábado (puxar não é perna)', () => {
    const sixDays = Object.fromEntries(
      ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'].map((d) => [
        d,
        [{ slot: 'MORNING', maxMinutes: 70 }],
      ]),
    ) as never;
    const of = (key: string, content: PlanSession['content'], n: number) => {
      const s = session({ key, content, estimatedRpe: 8 });
      return occ({
        planSessionKey: key,
        occurrence: n,
        priority: 'KEY',
        intense: true,
        strength: true,
        heavyLower: isHeavyLower(s),
        lowerGroups: loadedLowerGroups(s),
      });
    };
    const push = strength('Peito, ombros e tríceps', [ex('desenvolvimento_barra', 4)]);
    const plan = planWeek({
      ...base,
      windows: sixDays,
      modalities: ['STRENGTH'],
      occurrences: [1, 2].flatMap((n) => [
        of('PUSH', push, n),
        of('PULL', PULL, n),
        of('LEGS', QUADS, n),
      ]),
    });
    expect(plan.dropped).toEqual([]);
  });

  it('glúteo e quadríceps podem cair em dias seguidos; o mesmo grupo só quando não há outro jeito, com aviso', () => {
    const twoDays = {
      MON: [{ slot: 'MORNING', maxMinutes: 60 }],
      TUE: [{ slot: 'MORNING', maxMinutes: 60 }],
    } as never;
    const lower = (key: string, groups: string[]) =>
      occ({
        planSessionKey: key,
        priority: 'KEY',
        strength: true,
        heavyLower: true,
        lowerGroups: groups,
      });
    const split = planWeek({
      ...base,
      windows: twoDays,
      modalities: ['STRENGTH'],
      occurrences: [lower('GLU', ['glúteo']), lower('QUA', ['quadríceps'])],
    });
    expect(split.dropped).toEqual([]);
    expect(split.relaxedSpacing).toBe(false);
    const same = planWeek({
      ...base,
      windows: twoDays,
      modalities: ['STRENGTH'],
      occurrences: [lower('Q1', ['quadríceps']), lower('Q2', ['quadríceps', 'glúteo'])],
    });
    expect(same.dropped).toEqual([]);
    expect(same.relaxedSpacing).toBe(true);
    const threeDays = {
      MON: [{ slot: 'MORNING', maxMinutes: 60 }],
      TUE: [{ slot: 'MORNING', maxMinutes: 60 }],
      THU: [{ slot: 'MORNING', maxMinutes: 60 }],
    } as never;
    const spaced = planWeek({
      ...base,
      windows: threeDays,
      modalities: ['STRENGTH'],
      occurrences: [lower('Q1', ['quadríceps']), lower('Q2', ['quadríceps', 'glúteo'])],
    });
    expect(spaced.relaxedSpacing).toBe(false);
    expect(spaced.assignments.map((a) => a.date)).not.toEqual(['2026-11-02', '2026-11-03']);
  });

  it('mondayOf devolve a segunda-feira da semana', () => {
    expect(mondayOf('2026-11-05')).toBe('2026-11-02');
    expect(mondayOf('2026-11-08')).toBe('2026-11-02');
  });

  it('separa inferiores pesado de corrida intensa em 48 h', () => {
    const plan = planWeek({
      ...base,
      occurrences: [
        occ({ planSessionKey: 'LOW', heavyLower: true, priority: 'KEY' }),
        occ({ planSessionKey: 'RUN', intense: true, intenseRun: true, priority: 'KEY' }),
      ],
    });
    expect(plan.dropped).toHaveLength(0);
    const [a, b] = plan.assignments;
    const gap = Math.abs(Date.parse(a?.date ?? '') - Date.parse(b?.date ?? '')) / 86_400_000;
    expect(gap).toBeGreaterThanOrEqual(2);
  });

  it('não coloca duas sessões no mesmo dia e dá a vez à sessão-chave', () => {
    const only = { MON: [{ slot: 'EVENING', maxMinutes: 90 }] } as never;
    const plan = planWeek({
      ...base,
      windows: only,
      occurrences: [
        occ({ planSessionKey: 'COMP', priority: 'COMPLEMENTARY' }),
        occ({ planSessionKey: 'KEY', priority: 'KEY' }),
      ],
    });
    expect(plan.assignments.map((a) => a.planSessionKey)).toEqual(['KEY']);
    expect(plan.dropped.map((d) => d.planSessionKey)).toEqual(['COMP']);
  });

  it('sessão maior que a janela é descartada, nunca encaixada à força', () => {
    const plan = planWeek({ ...base, occurrences: [occ({ minutes: 150 })] });
    expect(plan.assignments).toHaveLength(0);
    expect(plan.dropped).toHaveLength(1);
  });

  it('não há teto de sessões intensas: todas entram se a agenda comporta', () => {
    const plan = planWeek({
      ...base,
      occurrences: [
        occ({ planSessionKey: 'I1', intense: true, priority: 'KEY' }),
        occ({ planSessionKey: 'I2', intense: true, priority: 'IMPORTANT' }),
        occ({ planSessionKey: 'I3', intense: true, priority: 'IMPORTANT' }),
        occ({ planSessionKey: 'I4', intense: true, priority: 'IMPORTANT' }),
      ],
    });
    expect(plan.assignments).toHaveLength(4);
  });

  it('mantém o descanso mínimo da semana', () => {
    const occurrences = Array.from({ length: 7 }, (_, i) =>
      occ({ planSessionKey: `S${i}`, priority: i === 0 ? 'KEY' : 'COMPLEMENTARY' }),
    );
    const plan = planWeek({ ...base, rules: { ...rules, minRestDaysPerWeek: 2 }, occurrences });
    expect(new Set(plan.assignments.map((a) => a.date)).size).toBeLessThanOrEqual(5);
  });

  it('semana de início parcial não agenda no passado', () => {
    const plan = planWeek({
      ...base,
      notBefore: '2026-11-05',
      occurrences: [occ({ occurrence: 1 }), occ({ occurrence: 2 })],
    });
    expect(plan.assignments.every((a) => a.date >= '2026-11-05')).toBe(true);
  });

  it('esporte externo com dia fixo ocupa o dia e entra no teto de intensidade', () => {
    const plan = planWeek({
      ...base,
      occurrences: [
        occ({
          planSessionKey: 'LUTA',
          fixedOn: '2026-11-03',
          intense: true,
          priority: 'IMPORTANT',
        }),
        occ({ planSessionKey: 'RUN', intense: true, intenseRun: true, priority: 'KEY' }),
      ],
    });
    const run = plan.assignments.find((a) => a.planSessionKey === 'RUN');
    expect(run).toBeDefined();
    expect(run?.date).not.toBe('2026-11-03');
    expect(plan.assignments.find((a) => a.planSessionKey === 'LUTA')?.date).toBe('2026-11-03');
  });
});
