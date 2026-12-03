import { describe, expect, it } from 'vitest';

import type { TrainingPlanStructure } from '@movivo/shared';

import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import {
  avoidedMuscleGroups,
  equipmentStyleOf,
  isMachineExercise,
  preferenceViolations,
  viableStrengthExercises,
} from './inputs';
import { parseStateView, type StateView } from './state-view';
import {
  trainingPreferencesCases,
  trainingPreferencesValidators,
} from './tasks/training-preferences';

const viewWith = (preferences: StateView['preferences']): StateView =>
  parseStateView({ preferences });

const pref = (key: string, value: string) => ({
  domain: 'EXERCISE',
  key,
  value,
  strength: 'STRONG',
});

const chest = EXERCISE_CATALOG.filter((e) => e.muscleGroups[0] === 'peito');
const machines = EXERCISE_CATALOG.filter(
  (e) => isMachineExercise(e) && e.muscleGroups[0] !== 'peito' && e.pattern !== 'CARDIO',
);

const planWith = (ids: string[]): TrainingPlanStructure =>
  ({
    sessions: [
      {
        title: 'Superiores',
        content: {
          modality: 'STRENGTH',
          exercises: ids.map((exerciseId) => ({ exerciseId, sets: 3 })),
        },
      },
    ],
  }) as unknown as TrainingPlanStructure;

describe('preferências de treino em texto livre', () => {
  it('grupo evitado sai do universo de exercícios', () => {
    const view = viewWith([pref('muscle:peito', 'DISLIKES')]);
    expect(avoidedMuscleGroups(view)).toEqual(new Set(['peito']));
    const viable = viableStrengthExercises(view, 'INTERMEDIATE');
    expect(viable.some((e) => e.muscleGroups[0] === 'peito')).toBe(false);
    expect(viable.length).toBeGreaterThan(0);
  });

  it('a verificação final aponta peito no plano de quem pediu "sem peito"', () => {
    const view = viewWith([pref('muscle:peito', 'DISLIKES')]);
    const found = preferenceViolations(planWith([chest[0]?.id ?? '']), view);
    expect(found[0]?.message).toContain('peito');
  });

  it('quem prefere peso livre não recebe um plano quase todo em máquina', () => {
    const view = viewWith([pref('equipment_style', 'FREE_WEIGHTS')]);
    expect(equipmentStyleOf(view)).toBe('FREE_WEIGHTS');
    const found = preferenceViolations(planWith(machines.slice(0, 5).map((e) => e.id)), view);
    expect(found[0]?.message).toContain('peso livre');
  });

  it('sem preferência registrada, nada muda', () => {
    expect(
      preferenceViolations(planWith(machines.slice(0, 5).map((e) => e.id)), viewWith([])),
    ).toEqual([]);
  });

  it('o agente não pode inventar grupo que o texto não cita', async () => {
    const input = trainingPreferencesCases[0]?.input as { text: string };
    const violations = trainingPreferencesValidators[0]?.(
      input,
      { avoidMuscleGroups: ['peito', 'panturrilha'], equipmentStyle: null, evidence: [] },
      { state: {}, methodology: {} },
    );
    expect(violations).toHaveLength(1);
  });
});
