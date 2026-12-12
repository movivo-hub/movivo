import { describe, expect, it } from 'vitest';

import type { PlanSession, TrainingPlanStructure, Weekday } from '@movivo/shared';

import { checkTrainingPlan, type PlanCheckContext } from './plan-check';

type Over = Partial<PlanSession> & { kind?: string; focus?: string };

const strength = (key: string, over: Over = {}): PlanSession =>
  ({
    key,
    title: `Força ${key}`,
    purpose: 'teste',
    priority: 'KEY',
    weeklyFrequency: 2,
    estimatedMinutes: 30,
    estimatedRpe: 5,
    content: { modality: 'STRENGTH', focus: over.focus ?? 'Corpo todo', exercises: [] },
    ...over,
  }) as unknown as PlanSession;

const run = (key: string, over: Over = {}): PlanSession =>
  ({
    key,
    title: `Corrida ${key}`,
    purpose: 'teste',
    priority: 'SUPPORT',
    weeklyFrequency: 2,
    estimatedMinutes: 20,
    estimatedRpe: 4,
    content: { modality: 'RUNNING', kind: over.kind ?? 'EASY', segments: [], terrain: 'ANY' },
    ...over,
  }) as unknown as PlanSession;

const days: Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI'];
const context: PlanCheckContext = {
  windows: days.map((weekday) => ({ weekday, slot: 'MORNING', maxMinutes: 60 })),
  maxSessionsPerWeek: 5,
  externalFixedDays: {},
  focus: ['STRENGTH', 'RUNNING'],
  rules: {
    minRestDaysPerWeek: 1,
    allowTwoSessionsSameDay: false,
    hoursBetweenHeavyLowerAndIntenseRun: null,
    weeklyLoadIncreaseMaxPct: null,
  } as never,
  minEasyDaysBetweenIntense: 0,
  recentWeeklyLoad: null,
  startsOn: '2026-11-09',
};

const plan = (
  sessions: PlanSession[],
  combinations: TrainingPlanStructure['combinations'],
): TrainingPlanStructure =>
  ({
    summary: 'x',
    modalityPriorities: [
      { modality: 'STRENGTH', priority: 1 },
      { modality: 'RUNNING', priority: 2 },
    ],
    phases: [{ name: 'Base', focus: 'x', weeks: 4, endsWithDeload: false }],
    sessions,
    combinations,
  }) as TrainingPlanStructure;

const about = (structure: TrainingPlanStructure) =>
  checkTrainingPlan(structure, context)
    .filter((v) => v.path.startsWith('combinations') || /sessões-chave/.test(v.message))
    .map((v) => ({ path: v.path, message: v.message, severity: v.severity ?? 'BLOCKING' }));

describe('sessão combinada no protocolo', () => {
  it('musculação curta e corrida leve na mesma janela passam sem ressalva', () => {
    expect(
      about(plan([strength('A'), run('R')], [{ keys: ['A', 'R'], weeklyFrequency: 2 }])),
    ).toEqual([]);
  });

  it('recusa combinação com sessão que não existe, da mesma modalidade, frequente demais ou maior que a janela', () => {
    const found = about(
      plan(
        [strength('A', { estimatedMinutes: 45 }), strength('B'), run('R', { weeklyFrequency: 1 })],
        [
          { keys: ['A', 'X'], weeklyFrequency: 1 },
          { keys: ['A', 'B'], weeklyFrequency: 1 },
          { keys: ['A', 'R'], weeklyFrequency: 2 },
        ],
      ),
    );
    expect(found).toEqual([
      {
        path: 'combinations.0',
        message: 'a combinação A + X cita sessão que não está no plano',
        severity: 'BLOCKING',
      },
      {
        path: 'combinations.1',
        message:
          'Força A e Força B são da mesma modalidade: a sessão combinada junta modalidades diferentes',
        severity: 'BLOCKING',
      },
      {
        path: 'combinations.1',
        message:
          'Força A + Força B somam 75 min e o aluno tem no máximo 60 min por janela: encurte uma delas ou não combine',
        severity: 'BLOCKING',
      },
      {
        path: 'combinations.2.weeklyFrequency',
        message: 'a combinação acontece 2× por semana, mais do que Força A (2×) ou Corrida R (1×)',
        severity: 'BLOCKING',
      },
      {
        path: 'combinations.2',
        message:
          'Força A + Corrida R somam 65 min e o aluno tem no máximo 60 min por janela: encurte uma delas ou não combine',
        severity: 'BLOCKING',
      },
    ]);
  });

  it('inferiores pesados com corrida intensa ficam como ressalva, não como bloqueio', () => {
    const found = about(
      plan(
        [strength('A', { focus: 'Inferiores', estimatedRpe: 7 }), run('R', { kind: 'INTERVALS' })],
        [{ keys: ['A', 'R'], weeklyFrequency: 1 }],
      ),
    );
    expect(found).toEqual([
      {
        path: 'combinations.0',
        message:
          'Força A + Corrida R: inferiores pesados e corrida intensa na mesma janela; a metodologia separa os dois',
        severity: 'ADVISORY',
      },
    ]);
  });

  it('mais de 4 sessões-chave é ressalva', () => {
    const keys = ['A', 'B', 'C', 'D', 'E'].map((key) => strength(key, { weeklyFrequency: 1 }));
    expect(about(plan(keys, undefined))).toEqual([
      {
        path: 'sessions',
        message: '5 sessões-chave; a orientação é no máximo 4',
        severity: 'ADVISORY',
      },
    ]);
  });
});
