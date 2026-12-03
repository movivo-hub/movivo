import { describe, expect, it } from 'vitest';

import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import { dislikedFromNotes, viableStrengthExercises } from './inputs';
import { parseStateView } from './state-view';

const viewWithNote = (summary: string) =>
  parseStateView({ safety: { activeSignals: [], healthRecords: [{ kind: 'NOTES', summary }] } });
const names = (ids: Set<string>) =>
  [...ids].map((id) => EXERCISE_CATALOG.find((e) => e.id === id)?.name).sort();

describe('exercícios que o aluno prefere evitar (nota da anamnese)', () => {
  it('"Mesa flexora e cadeira flexora." exclui as duas', () => {
    const ids = dislikedFromNotes(viewWithNote('Prefere evitar: Mesa flexora e cadeira flexora.'));
    expect(names(ids)).toContain('Mesa Flexora (Máquina)');
    expect(names(ids)).toContain('Cadeira Flexora (Máquina)');
    expect(names(ids).some((n) => /stiff|Romeno/.test(n ?? ''))).toBe(false);
  });

  it('o motivo entre parênteses não vira exercício', () => {
    const ids = dislikedFromNotes(
      viewWithNote('Prefere evitar: Mesa flexora (sinusite crônica, não consigo ficar de bruços).'),
    );
    expect(names(ids)).toEqual(['Mesa Flexora (Máquina)']);
  });

  it('"Agachamento no smith, prefiro livre" exclui só o smith', () => {
    const ids = dislikedFromNotes(
      viewWithNote('Prefere evitar: Agachamento no smith, prefiro livre.'),
    );
    expect(names(ids).length).toBeGreaterThan(0);
    expect(names(ids).every((n) => /Smith/.test(n ?? ''))).toBe(true);
  });

  it('sem nota, nada excluído', () => {
    expect(dislikedFromNotes(parseStateView({})).size).toBe(0);
  });
});

describe('dor moderada da anamnese: cautela, não exclusão do grupo inteiro', () => {
  const painView = (
    summary: string,
    extra: { kind: string; summary: string; movementTags: string[] }[] = [],
  ) =>
    parseStateView({
      safety: {
        activeSignals: [],
        healthRecords: [{ kind: 'PAIN', summary, movementTags: ['SHOULDER'] }, ...extra],
      },
      training: {
        modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
        venues: [],
      },
    });
  const groupsOf = (view: ReturnType<typeof parseStateView>) =>
    new Set(viableStrengthExercises(view, 'INTERMEDIATE').map((e) => e.muscleGroups[0]));
  const namesOf = (view: ReturnType<typeof parseStateView>) =>
    viableStrengthExercises(view, 'INTERMEDIATE').map((e) => e.name);

  it('ombro 6/10 na elevação lateral: peito e costas continuam; elevação lateral e desenvolvimento saem', () => {
    const view = painView(
      'Dor 6/10; tendência STABLE; piora com: Elevação lateral, na região lateral do braço.',
    );
    const groups = groupsOf(view);
    expect(groups.has('peito')).toBe(true);
    expect(groups.has('costas')).toBe(true);
    const names = namesOf(view);
    expect(names.some((n) => /^Elevação Lateral/.test(n))).toBe(false);
    expect(
      viableStrengthExercises(view, 'INTERMEDIATE').some((e) => e.pattern === 'VERTICAL_PUSH'),
    ).toBe(false);
  });

  it('ombro 8/10: a região continua fora', () => {
    expect(groupsOf(painView('Dor 8/10; tendência STABLE')).has('peito')).toBe(false);
  });

  it('a mesma região com outra restrição registrada continua fora', () => {
    const view = painView('Dor 5/10; tendência STABLE', [
      { kind: 'SURGERY', summary: 'Cirurgia no ombro', movementTags: ['SHOULDER'] },
    ]);
    expect(groupsOf(view).has('peito')).toBe(false);
  });
});
