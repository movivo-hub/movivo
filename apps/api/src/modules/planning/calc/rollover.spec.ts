import { describe, expect, it } from 'vitest';

import type { PlanPhase, PlanSession } from '@movivo/shared';

import { devMethodologyParameters } from '../../../core/database/seed-methodology';
import { recoveryDose } from './params';
import {
  firstWeekOf,
  horizonWeeks,
  isDeloadWeek,
  phaseOfWeek,
  planWeekOf,
  runningProgressionAdjustment,
  weekAdjustment,
  weekIndexOf,
} from './rollover';

const phases: PlanPhase[] = [
  { name: 'Base', focus: 'Técnica', weeks: 4, endsWithDeload: true },
  { name: 'Acúmulo', focus: 'Volume', weeks: 3, endsWithDeload: false },
];

describe('continuidade da agenda', () => {
  it('conta a semana do plano a partir da segunda-feira do início', () => {
    expect(weekIndexOf('2026-11-04', '2026-11-02')).toBe(0);
    expect(weekIndexOf('2026-11-04', '2026-11-09')).toBe(1);
    expect(weekIndexOf('2026-11-04', '2026-11-30')).toBe(4);
  });

  it('plano que começa no fim da semana conta a primeira semana cheia como a primeira', () => {
    expect(weekIndexOf('2026-12-13', '2026-12-07')).toBe(0);
    expect(weekIndexOf('2026-12-13', '2026-12-14')).toBe(0);
    expect(weekIndexOf('2026-12-13', '2027-01-18')).toBe(5);
  });

  it('início até quinta vale a própria semana; de sexta em diante, a seguinte', () => {
    const starts = ['2026-12-07', '2026-12-10', '2026-12-11', '2026-12-13'];
    expect(starts.map(firstWeekOf)).toEqual([
      '2026-12-07',
      '2026-12-07',
      '2026-12-14',
      '2026-12-14',
    ]);
  });

  it('a semana leve é a última da fase que termina com deload', () => {
    expect([0, 1, 2, 3].map((i) => isDeloadWeek(phases, i))).toEqual([false, false, false, true]);
    expect([4, 5, 6].map((i) => isDeloadWeek(phases, i))).toEqual([false, false, false]);
  });

  it('passado o fim do plano não há semana leve: ela só existe quando o protocolo a prevê', () => {
    expect([7, 10, 11, 14].map((i) => isDeloadWeek(phases, i))).toEqual([
      false,
      false,
      false,
      false,
    ]);
  });

  it('protocolo sem mesociclo de deload nunca tem semana leve', () => {
    const none: PlanPhase[] = [{ name: 'Base', focus: 'Técnica', weeks: 8, endsWithDeload: false }];
    expect(Array.from({ length: 8 }, (_, i) => isDeloadWeek(none, i)).some(Boolean)).toBe(false);
  });

  it('fase inteira de recuperação é semana leve do começo ao fim', () => {
    const recovery: PlanPhase = {
      name: 'Semana leve',
      focus: 'Recuperar',
      weeks: 1,
      endsWithDeload: false,
      mesocycle: 'DELOAD',
    };
    expect([3, 4].map((i) => isDeloadWeek([...phases.slice(0, 1), recovery], i))).toEqual([
      true,
      true,
    ]);
  });

  it('diz em que semana e fase o aluno está, e o foco só quando há mais de uma fase', () => {
    const plan = { startsOn: '2026-11-02', phases };
    expect(planWeekOf(plan, '2026-11-02')).toEqual({
      week: 1,
      weeks: 7,
      name: 'Base',
      focus: 'Técnica',
      light: false,
    });
    expect(planWeekOf(plan, '2026-11-23')).toMatchObject({ week: 4, light: true });
    expect(planWeekOf(plan, '2026-11-30')).toMatchObject({ week: 5, name: 'Acúmulo' });
    expect(planWeekOf(plan, '2026-12-21')).toBeNull();
    expect(planWeekOf({ ...plan, phases: phases.slice(0, 1) }, '2026-11-02')?.focus).toBeNull();
    expect(phaseOfWeek(phases, 9)).toBeUndefined();
  });

  it('o horizonte cobre a semana corrente e a seguinte', () => {
    expect(horizonWeeks('2026-11-04')).toEqual(['2026-11-02', '2026-11-09']);
  });
});

describe('ajuste da semana leve', () => {
  const dose = recoveryDose(devMethodologyParameters('STRENGTH'));
  const sessionOf = (content: object, estimatedMinutes: number) =>
    ({ content, estimatedMinutes }) as never;

  it('musculação segue a metodologia: menos séries e mais folga, sem mexer nos exercícios', () => {
    const lift = { modality: 'STRENGTH', focus: 'x', exercises: [] };
    expect(weekAdjustment(sessionOf(lift, 50), phases, 3, { setsFactor: 0.6, minRir: 4 })).toEqual({
      shorten: { targetMinutes: 30, factor: 0.6 },
      recovery: { minRir: 4 },
    });
    expect(
      weekAdjustment(sessionOf(lift, 12), phases, 3, dose)?.shorten?.targetMinutes,
    ).toBeGreaterThanOrEqual(10);
  });

  it('corrida cai para 70% e a aula do esporte de fora fica como é', () => {
    const run = { modality: 'RUNNING', kind: 'EASY', workoutType: 'EASY_RUN', segments: [] };
    expect(weekAdjustment(sessionOf(run, 50), phases, 3, dose)).toEqual({
      shorten: { targetMinutes: 35, factor: 0.7 },
    });
    const sport = { modality: 'EXTERNAL_SPORT', plannedMinutes: 60 };
    expect(weekAdjustment(sessionOf(sport, 60), phases, 3, dose)).toBeUndefined();
  });

  it('fora da semana leve vale a progressão, e plano escrito como recuperação não é reduzido', () => {
    const run = { modality: 'RUNNING', kind: 'EASY', workoutType: 'EASY_RUN', segments: [] };
    expect(weekAdjustment(sessionOf(run, 50), phases, 1, dose)).toEqual({
      progress: { factor: 1.05 },
    });
    const recovery: PlanPhase[] = [
      { name: 'Leve', focus: 'x', weeks: 2, endsWithDeload: false, mesocycle: 'DELOAD' },
    ];
    expect(weekAdjustment(sessionOf(run, 50), recovery, 1, dose)).toBeUndefined();
  });

  it('sem parâmetros publicados usa 40% menos séries e 4 repetições em reserva', () => {
    expect(recoveryDose(undefined)).toEqual({ setsFactor: 0.6, minRir: 4 });
    expect(
      recoveryDose({
        periodization: { deloadVolumeReductionPct: 50 },
        intensity: { rirByPhase: { DELOAD: { rir: { min: 3, max: 5 } } } },
      } as never),
    ).toEqual({ setsFactor: 0.5, minRir: 3 });
  });
});

describe('periodização da corrida na agenda', () => {
  const run = (
    kind: 'EASY' | 'LONG' | 'INTERVALS',
    workoutType?: string,
  ): Pick<PlanSession, 'content'> =>
    ({
      content: {
        modality: 'RUNNING',
        kind,
        ...(workoutType ? { workoutType } : {}),
        segments: [],
        terrain: 'ANY',
      },
    }) as never;

  it('a primeira semana é a do plano; as seguintes crescem 5% por semana', () => {
    const factors = [0, 1, 2, 3].map(
      (week) => runningProgressionAdjustment(run('INTERVALS', 'FARTLEK'), week)?.progress?.factor,
    );
    expect(factors).toEqual([undefined, 1.05, 1.1, 1.15]);
  });

  it('o acúmulo tem teto, e o longão cresce menos', () => {
    expect(runningProgressionAdjustment(run('EASY', 'EASY_RUN'), 12)?.progress?.factor).toBe(1.2);
    expect(runningProgressionAdjustment(run('LONG', 'LONG_RUN'), 12)?.progress?.factor).toBe(1.1);
  });

  it('plano sem treino do catálogo ou de outra modalidade fica como está', () => {
    expect(runningProgressionAdjustment(run('EASY'), 3)).toBeUndefined();
    expect(
      runningProgressionAdjustment(
        { content: { modality: 'STRENGTH', focus: 'x', exercises: [] } } as never,
        3,
      ),
    ).toBeUndefined();
  });
});
