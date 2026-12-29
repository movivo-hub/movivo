import { describe, expect, it, vi } from 'vitest';

import type { PlanSession, TrainingPlanStructure } from '@movivo/shared';

import { fakeTransaction } from '../../core/database/fake-transaction.fixture';
import { studentNow } from '../../core/time/student-clock';
import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import { CARDIO_PROFILE } from './calc/cardio';
import * as inputs from './inputs';
import { ProtocolReviewService } from './protocol-review.service';
import { parseStateView } from './state-view';

vi.mock('./inputs', async (original) => {
  const actual = await original<typeof import('./inputs')>();
  return { ...actual, nutritionInputOf: vi.fn(actual.nutritionInputOf) };
});

vi.mock('./tasks/nutrition', async (original) => ({
  ...(await original<typeof import('./tasks/nutrition')>()),
  nutritionEditValidators: [() => []],
  rebuildNutrition: (structure: unknown) => ({ structure, violations: [] }),
}));

const PLAN = '22222222-2222-4222-8222-222222222222';
const training = { type: 'PUBLISH_TRAINING_PLAN', planId: PLAN } as const;
const nutrition = { type: 'PUBLISH_NUTRITION_PLAN', planId: PLAN } as const;

const view = parseStateView({
  availability: [
    {
      kind: 'AVAILABILITY',
      windows: ['MON', 'TUE', 'WED', 'THU', 'FRI'].map((weekday) => ({
        weekday,
        slot: 'MORNING',
        maxMinutes: 60,
      })),
      variesWeekly: false,
      maxSessionsPerWeek: 5,
    },
  ],
  safety: {
    activeSignals: [],
    healthRecords: [{ kind: 'NOTES', summary: 'Prefere evitar: leg press' }],
  },
  training: {
    modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
    venues: ['FULL_GYM'],
  },
});

type Exercise = Record<string, unknown>;

const legPress: Exercise = {
  exerciseId: 'leg_press_horizontal_maquina',
  name: 'Leg Press Horizontal (Máquina)',
  sets: 3,
  reps: { min: 10, max: 12 },
  loadStrategy: 'FIXED_LOAD',
  restSeconds: 90,
};
const eliptico: Exercise = {
  exerciseId: 'eliptico',
  name: 'Elíptico',
  sets: 1,
  durationSeconds: 1200,
  loadStrategy: 'FIXED_LOAD',
  restSeconds: 0,
};

const structureWith = (exercises: Exercise[]): TrainingPlanStructure => ({
  summary: 'Pernas com cardio no fim.',
  modalityPriorities: [{ modality: 'STRENGTH', priority: 1 }],
  phases: [{ name: 'Base', focus: 'Técnica', weeks: 4, endsWithDeload: false }],
  sessions: [
    {
      key: 'PERNAS',
      title: 'Pernas',
      purpose: 'Base de pernas.',
      priority: 'KEY',
      weeklyFrequency: 2,
      estimatedMinutes: 45,
      estimatedRpe: 6,
      content: { modality: 'STRENGTH', focus: 'Pernas', exercises },
    } as unknown as PlanSession,
  ],
});

function serviceWith(structure: unknown, publishedOf = vi.fn().mockResolvedValue(null)) {
  const service = new ProtocolReviewService(
    fakeTransaction().db,
    {} as never,
    { publishedOf } as never,
    { getAll: () => EXERCISE_CATALOG } as never,
    { byIds: vi.fn().mockResolvedValue([]) } as never,
  );
  const internals = service as unknown as Record<string, unknown>;
  internals.plan = vi.fn().mockResolvedValue({
    id: PLAN,
    deliveredVersion: null,
    status: 'DRAFT',
    goalId: null,
    startsOn: null,
    structure,
  });
  const clock = studentNow(new Date('2026-12-14T12:00:00Z'), null);
  internals.readState = vi.fn().mockResolvedValue({ view, today: clock.data, slices: {}, clock });
  return service;
}

const issuesOf = async (promise: Promise<unknown>) => {
  try {
    await promise;
  } catch (error) {
    return (
      error as { getResponse(): { issues: { path: string; message: string }[] } }
    ).getResponse().issues;
  }
  throw new Error('esperava recusa');
};

describe('protocolo editado pela equipe (ADMIN ou profissional)', () => {
  it('exercício fora da lista automática passa com aviso e o cardio de máquina vai por tempo', async () => {
    const structure = structureWith([legPress, eliptico]);
    const edited = await serviceWith(structure).validate('user', training, {
      kind: 'TRAINING',
      structure,
    });
    expect(edited.advisories).toEqual([
      '"Leg Press Horizontal (Máquina)" está fora da lista automática do aluno (local, nível, restrições ou rejeição) e foi mantido por escolha da equipe',
    ]);
    if (edited.kind !== 'TRAINING') throw new Error('esperava treino');
    const content = edited.structure.sessions[0]?.content;
    expect(content?.modality === 'STRENGTH' && content.exercises.map((e) => e.exerciseId)).toEqual([
      'leg_press_horizontal_maquina',
      'eliptico',
    ]);
  });

  it('sem nada fora da lista, não há aviso', async () => {
    const structure = structureWith([eliptico]);
    const edited = await serviceWith(structure).validate('user', training, {
      kind: 'TRAINING',
      structure,
    });
    expect(edited.advisories).toBeUndefined();
  });

  it('recusa o que não existe no catálogo e a medida trocada (repetição no cardio, tempo no leg press)', async () => {
    const structure = structureWith([
      { ...legPress, exerciseId: 'nao_existe', name: 'Inventado' },
      { ...eliptico, reps: { min: 10, max: 12 } },
      { ...legPress, durationSeconds: 60 },
    ]);
    const issues = await issuesOf(
      serviceWith(structure).validate('user', training, { kind: 'TRAINING', structure }),
    );
    expect(issues).toEqual(
      expect.arrayContaining([
        {
          path: 'sessions.0.content.exercises.0.exerciseId',
          message: '"Inventado" não existe no catálogo de exercícios',
        },
        {
          path: 'sessions.0.content.exercises.1.reps',
          message: '"Elíptico" é prescrito por tempo',
        },
        {
          path: 'sessions.0.content.exercises.2.durationSeconds',
          message: '"Leg Press Horizontal (Máquina)" é prescrito por repetições',
        },
      ]),
    );
  });

  it('a lista de opções da tela traz o catálogo todo, com cardio de máquina por tempo', async () => {
    const structure = structureWith([legPress]);
    const review = await serviceWith(structure).view('user', training, true);
    if (review.kind !== 'TRAINING') throw new Error('esperava treino');
    const ids = review.exerciseOptions.map((o) => o.id);
    expect(ids).toContain('leg_press_horizontal_maquina');
    expect(review.exerciseOptions.find((o) => o.id === 'eliptico')?.measurement).toBe('DURATION');
  });
});

describe('opções de exercício da equipe', () => {
  it('todo o catálogo de força e o cardio que tem perfil de intensidade', () => {
    const choices = inputs.teamExerciseChoices(EXERCISE_CATALOG);
    expect(choices.every((e) => e.pattern !== 'CARDIO' || CARDIO_PROFILE[e.id] !== undefined)).toBe(
      true,
    );
    expect(choices.map((e) => e.id)).toEqual(
      expect.arrayContaining(['leg_press_horizontal_maquina', 'eliptico']),
    );
    const [first] = EXERCISE_CATALOG;
    if (!first) throw new Error('catálogo vazio');
    expect(
      inputs.teamExerciseChoices([{ ...first, id: 'cardio_sem_perfil', pattern: 'CARDIO' }]),
    ).toEqual([]);
    expect(inputs.teamExerciseChoices().length).toBe(choices.length);
  });
});

describe('plano alimentar editado', () => {
  it('confere os limites pela estratégia escolhida na edição, não pela do rascunho', async () => {
    const service = serviceWith(
      { strategy: 'SURPLUS' },
      vi.fn().mockResolvedValue({ parameters: {} }),
    );
    await expect(
      service.validate('user', nutrition, {
        kind: 'NUTRITION',
        structure: { strategy: 'RECOMPOSITION' },
      } as never),
    ).rejects.toThrow('Faltam dados do aluno para conferir o plano alimentar.');
    expect(vi.mocked(inputs.nutritionInputOf).mock.calls[0]?.[2]).toMatchObject({
      strategy: 'RECOMPOSITION',
      enduranceFocus: false,
    });
  });

  it('com os dados do aluno, relê os alimentos do plano e guarda o ajuste de energia aprendido', async () => {
    const structure = { strategy: 'DEFICIT', energyAdjustmentKcal: -150, meals: [] };
    vi.mocked(inputs.nutritionInputOf).mockReturnValueOnce({ foods: [] } as never);
    const edited = await serviceWith(
      structure,
      vi.fn().mockResolvedValue({ parameters: {} }),
    ).validate('user', nutrition, { kind: 'NUTRITION', structure } as never);
    expect(edited).toEqual({ kind: 'NUTRITION', structure });
    expect(vi.mocked(inputs.nutritionInputOf).mock.lastCall?.[2]).toMatchObject({
      learnedKcal: -150,
    });
  });

  it('sem metodologia de nutrição publicada, recusa', async () => {
    await expect(
      serviceWith({ strategy: 'SURPLUS' }).validate('user', nutrition, {
        kind: 'NUTRITION',
        structure: { strategy: 'RECOMPOSITION' },
      } as never),
    ).rejects.toThrow('A metodologia de nutrição não está publicada.');
  });
});
