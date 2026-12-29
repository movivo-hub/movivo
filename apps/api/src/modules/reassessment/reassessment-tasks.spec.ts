import { describe, expect, it } from 'vitest';

import type { ValidationContext } from '../../core/agents/agent-task';
import { reassessmentAnswers } from './reassessment-answers.fixture';
import {
  cycleReviewTask,
  cycleWrapUpInputSchema,
  cycleWrapUpTask,
  type CycleReview,
  type CycleReviewInput,
} from './reassessment-tasks';
import { NO_STUDENT_CHANGES } from './student-changes';

const ctx: ValidationContext = { state: {}, methodology: {} };

const input = (over: Partial<CycleReviewInput> = {}): CycleReviewInput => ({
  cycle: { startsOn: '2026-12-12', endedOn: '2027-01-10', weeks: 4, phases: [] },
  weeks: [],
  measurements: [],
  answers: reassessmentAnswers(),
  loadMetrics: null,
  checkIns: { answeredDays: 0, avgEnergy: null, avgSleep: null, avgStress: null, avgMood: null },
  pain: [],
  photos: null,
  ...over,
});

const review = (over: Partial<CycleReview> = {}): CycleReview => ({
  summary: 'Ciclo consistente, com 85% das sessões feitas e carga bem tolerada.',
  achievements: ['85% das sessões feitas'],
  gaps: [],
  comparison: [],
  goalStatus: 'ON_TRACK',
  nextCycle: {
    training: {
      mesocycle: 'STRENGTH',
      focus: 'Força nos padrões principais',
      volume: 'MAINTAIN',
      changes: [],
      includeDeloadMesocycle: false,
    },
    nutrition: {
      focus: 'Refeições práticas e fibras',
      energy: 'MAINTAIN',
      healthFocus: [],
      changes: [],
    },
  },
  professionalFlags: [],
  studentChanges: NO_STUDENT_CHANGES,
  ...over,
});

const paths = async (given: CycleReviewInput, output: CycleReview) =>
  (await Promise.all(cycleReviewTask.validators.map((v) => v(given, output, ctx))))
    .flat()
    .map((violation) => violation.path);

describe('cycle.review_and_plan', () => {
  it('fecha o ciclo com ou sem resposta do aluno', async () => {
    expect(await paths(input(), review())).toEqual([]);
    expect(await paths(input({ answers: null }), review())).toEqual([]);
    expect(cycleReviewTask.input.safeParse(input({ answers: null })).success).toBe(true);
  });

  it('dor ou condição nova pede sinal ao profissional', async () => {
    const hurt = input({
      answers: reassessmentAnswers({
        health: { newPainOrInjury: true, newCondition: false, notes: 'Joelho' },
      }),
    });
    expect(await paths(hurt, review())).toContain('professionalFlags');
    expect(await paths(hurt, review({ professionalFlags: ['Dor nova no joelho'] }))).toEqual([]);
  });

  it('recuperação programada pede pelo menos 4 semanas de dados', async () => {
    const base = review();
    const withDeload = review({
      nextCycle: {
        ...base.nextCycle,
        training: { ...base.nextCycle.training, includeDeloadMesocycle: true },
      },
    });
    expect(await paths(input(), withDeload)).toContain('nextCycle.training.includeDeloadMesocycle');
  });

  it('o que ele não escreveu sai das mudanças de cadastro antes de valer', () => {
    const { repair } = cycleReviewTask;
    const invented = review({
      studentChanges: {
        goal: 'FAT_LOSS',
        food: [{ type: 'FOOD_ALLERGY', allergen: 'camarão', severity: 'ALLERGY' }],
      },
    });
    expect(repair?.(input(), invented, ctx).studentChanges).toEqual(NO_STUDENT_CHANGES);
  });

  it('explica a escala de estresse e o que fazer sem resposta', () => {
    expect(cycleReviewTask.instructions).toContain('5 é muito estressado');
    expect(cycleReviewTask.instructions).toContain('ele não respondeu a reavaliação');
  });
});

describe('communication.cycle_wrap_up', () => {
  const { summary, achievements, goalStatus } = review();

  it('recebe se ele respondeu, para não agradecer uma resposta que não veio', () => {
    const wrapUp = { firstName: 'Ana', review: { summary, achievements, goalStatus } };
    expect(cycleWrapUpInputSchema.safeParse({ ...wrapUp, answered: false }).success).toBe(true);
    expect(cycleWrapUpInputSchema.safeParse(wrapUp).success).toBe(false);
    expect(cycleWrapUpTask.instructions).toContain('"answered" for false');
  });
});
