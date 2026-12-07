import { describe, expect, it } from 'vitest';

import { adaptAfterTrial, sweatRateOf } from './fueling-adapt';
import { fallbackProtocol } from './fueling-fallback';
import {
  DEFAULT_RACE_FUELING_RULES,
  expectedRaceMinutes,
  fuelingLimits,
  raceFuelingRules,
  type FuelingLimitsInput,
} from './fueling-limits';
import { fuelingViolations } from './race-tasks';

const base: FuelingLimitsInput = {
  rules: DEFAULT_RACE_FUELING_RULES,
  raceKind: 'ROAD_RUN',
  expectedMinutes: 140,
  bodyMassKg: 70,
  climate: 'MILD',
  daysUntilRace: 70,
  sweatRateMlPerHour: null,
  clinical: false,
};

describe('fuelingLimits', () => {
  it('meia de ~2h20: carboidrato 30–60 g/h, supercompensação de 1 dia e cafeína por kg', () => {
    const limits = fuelingLimits(base);
    expect(limits.carbGPerHour).toEqual({ min: 30, max: 60 });
    expect(limits.carbLoading?.days).toBe(1);
    expect(limits.conservative).toBe(false);
    expect(limits.trialsRequired).toBe(3);
    const caffeine = limits.ergogenics.find((e) => e.kind === 'CAFFEINE');
    expect(caffeine?.dose).toEqual({ min: 200, max: 425 });
    expect(limits.ergogenics.some((e) => e.kind === 'SODIUM_BICARBONATE')).toBe(false);
  });

  it('prova perto demais para testar: protocolo conservador, nada novo', () => {
    const limits = fuelingLimits({ ...base, daysUntilRace: 6 });
    expect(limits.conservative).toBe(true);
    expect(limits.trialsRequired).toBe(0);
    expect(limits.ergogenics).toEqual([]);
  });

  it('caso clínico não recebe recurso ergogênico automático', () => {
    expect(fuelingLimits({ ...base, clinical: true }).ergogenics).toEqual([]);
  });

  it('taxa de suor medida define a faixa de líquido sem passar do que se perde', () => {
    const limits = fuelingLimits({ ...base, sweatRateMlPerHour: 900 });
    expect(limits.fluidMlPerHour.max).toBeLessThanOrEqual(800);
    expect(limits.fluidMlPerHour.min).toBeGreaterThanOrEqual(400);
  });

  it('5 km: sem carboidrato durante, bicarbonato e nitrato liberados', () => {
    const limits = fuelingLimits({ ...base, expectedMinutes: 30 });
    expect(limits.carbGPerHour).toEqual({ min: 0, max: 0 });
    expect(limits.carbLoading).toBeNull();
    expect(limits.ergogenics.map((e) => e.kind).sort()).toEqual([
      'CAFFEINE',
      'NITRATE',
      'SODIUM_BICARBONATE',
    ]);
  });

  it('metodologia publicada manda: recurso não liberado não aparece', () => {
    const rules = raceFuelingRules({ raceFueling: { allowedErgogenics: ['CAFFEINE'] } });
    const limits = fuelingLimits({ ...base, rules, expectedMinutes: 30 });
    expect(limits.ergogenics.map((e) => e.kind)).toEqual(['CAFFEINE']);
  });

  it('duração esperada vem da meta recomendada; sem ela, de um ritmo prudente', () => {
    expect(
      expectedRaceMinutes({
        raceKind: 'ROAD_RUN',
        distanceMeters: 21_097,
        recommendedTargetSeconds: 9_000,
        projectedSlowSeconds: null,
      }),
    ).toBe(150);
    expect(
      Math.round(
        expectedRaceMinutes({
          raceKind: 'ROAD_RUN',
          distanceMeters: 10_000,
          recommendedTargetSeconds: null,
          projectedSlowSeconds: null,
        }),
      ),
    ).toBe(75);
  });
});

describe('adaptAfterTrial', () => {
  const limits = fuelingLimits(base);
  const targets = { carbGPerHour: 50, fluidMlPerHour: 500, sodiumMgPerHour: 400 };
  const feedback = {
    followedPlan: 'FULL' as const,
    giDistress: 1,
    symptoms: [],
    energyLate: 4,
    muscleCramps: false,
  };

  it('desconforto forte baixa o carboidrato', () => {
    const out = adaptAfterTrial({
      targets,
      limits,
      feedback: { ...feedback, giDistress: 7, symptoms: ['NAUSEA'] },
      testedErgogenic: null,
      maxBodyMassLossPct: 2,
    });
    expect(out.targets.carbGPerHour).toBe(35);
    expect(out.notes[0]).toMatch(/baixa de 50 para 35/);
  });

  it('cafeína mal tolerada sai do protocolo', () => {
    const out = adaptAfterTrial({
      targets,
      limits,
      feedback: { ...feedback, symptoms: ['JITTERS'] },
      testedErgogenic: 'CAFFEINE',
      maxBodyMassLossPct: 2,
    });
    expect(out.dropErgogenic).toBe('CAFFEINE');
    expect(out.targets.carbGPerHour).toBe(50);
  });

  it('estômago tranquilo e energia acabando sobe o carboidrato até o teto', () => {
    const out = adaptAfterTrial({
      targets: { ...targets, carbGPerHour: 55 },
      limits,
      feedback: { ...feedback, energyLate: 1 },
      testedErgogenic: null,
      maxBodyMassLossPct: 2,
    });
    expect(out.targets.carbGPerHour).toBe(60);
  });

  it('câimbra e perda de peso alta sobem sódio e líquido; taxa de suor medida', () => {
    const out = adaptAfterTrial({
      targets,
      limits,
      feedback: {
        ...feedback,
        muscleCramps: true,
        weightBeforeKg: 70,
        weightAfterKg: 68.2,
        fluidTakenMl: 500,
        durationMinutes: 120,
      },
      testedErgogenic: null,
      maxBodyMassLossPct: 2,
    });
    expect(out.targets.sodiumMgPerHour).toBe(550);
    expect(out.targets.fluidMlPerHour).toBe(650);
    expect(out.sweatRateMlPerHour).toBe(1150);
  });

  it('teste não feito repete a etapa sem mudar nada', () => {
    const out = adaptAfterTrial({
      targets,
      limits,
      feedback: { ...feedback, followedPlan: 'NO' },
      testedErgogenic: null,
      maxBodyMassLossPct: 2,
    });
    expect(out.repeatStage).toBe(true);
    expect(out.targets).toEqual(targets);
  });

  it('sem pesagem não há taxa de suor', () => {
    expect(sweatRateOf(feedback)).toBeNull();
  });
});

describe('linguagem do protocolo para o aluno', () => {
  it('recusa linguagem interna no texto do aluno, mas não na nota do nutricionista', () => {
    const limits = fuelingLimits(base);
    const protocol = {
      ...fallbackProtocol(limits, 'INITIAL', null),
      summary: 'Doses dentro da metodologia, para validação do nutricionista.',
      professionalNote: 'Proposta para validação: revisar as doses.',
    };
    const found = fuelingViolations(limits, 'INITIAL', protocol);
    expect(found.map((v) => v.path)).toEqual(['summary', 'summary']);
  });
});

describe('protocolo de reserva', () => {
  it.each([
    ['meia com cafeína', { ...base }],
    ['5 km com três recursos', { ...base, expectedMinutes: 30 }],
    ['maratona no calor', { ...base, expectedMinutes: 260, climate: 'HOT' as const }],
    ['prova perto', { ...base, daysUntilRace: 5 }],
    ['um teste só', { ...base, daysUntilRace: 10 }],
  ])('%s passa nos mesmos validadores do agente', (_label, input) => {
    const limits = fuelingLimits(input);
    const initial = fallbackProtocol(limits, 'INITIAL', null);
    expect(fuelingViolations(limits, 'INITIAL', initial)).toEqual([]);
    const final = fallbackProtocol(limits, 'FINAL', initial);
    expect(fuelingViolations(limits, 'FINAL', final)).toEqual([]);
  });
});
