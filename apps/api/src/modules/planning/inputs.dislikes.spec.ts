import { describe, expect, it } from 'vitest';

import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import {
  dislikedFromNotes,
  painCautionOf,
  painCautionTags,
  selectStrengthCandidates,
  viableStrengthExercises,
} from './inputs';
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

describe('dor forte no joelho: cautela sem apagar coxa e posterior', () => {
  const kneeView = (summary: string, extra: { kind: string; movementTags: string[] }[] = []) =>
    parseStateView({
      safety: {
        activeSignals: [],
        healthRecords: [
          { kind: 'PAIN', summary, movementTags: ['KNEE'] },
          ...extra.map((r) => ({ ...r, summary: 'registro' })),
        ],
      },
      training: {
        modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
        venues: [],
      },
    });
  const viable = (view: ReturnType<typeof parseStateView>) =>
    viableStrengthExercises(view, 'INTERMEDIATE');

  it('joelho 7/10: sem agachamento, leg press e afundo; extensora, flexora e terra romeno continuam', () => {
    const exercises = viable(
      kneeView('Dor 7/10; tendência IMPROVING; piora com: leg press e hack'),
    );
    const groups = new Set(exercises.map((e) => e.muscleGroups[0]));
    expect(groups.has('quadríceps')).toBe(true);
    expect(groups.has('posterior de coxa')).toBe(true);
    const kneeLoaded = exercises.filter((e) => e.contraindicatedFor.includes('KNEE'));
    expect(kneeLoaded.every((e) => e.pattern === 'ISOLATION' || e.pattern === 'HINGE')).toBe(true);
    const names = exercises.map((e) => e.name);
    expect(names).toContain('Cadeira Extensora (Máquina)');
    expect(names).toContain('Mesa Flexora (Máquina)');
    expect(names.some((n) => /^Levantamento Terra Romeno/.test(n))).toBe(true);
    expect(names.filter((n) => /^(Leg Press|Agachamento|Afundo)/.test(n))).toEqual([]);
  });

  it('o gatilho da dor tira o exercício mesmo no padrão liberado', () => {
    const names = viable(kneeView('Dor 8/10; tendência STABLE; piora com: cadeira extensora')).map(
      (e) => e.name,
    );
    expect(names.some((n) => /^Cadeira Extensora/.test(n))).toBe(false);
    expect(names).toContain('Mesa Flexora (Máquina)');
  });

  it('cirurgia ou lesão registrada no joelho continua tirando a região', () => {
    const view = kneeView('Dor 7/10; tendência STABLE', [
      { kind: 'SURGERY', movementTags: ['KNEE'] },
    ]);
    expect(new Set(viable(view).map((e) => e.muscleGroups[0])).has('quadríceps')).toBe(false);
    expect(painCautionTags(view).size).toBe(0);
  });

  it('duas dores no joelho somam os gatilhos e valem pela mais forte', () => {
    const view = parseStateView({
      safety: {
        activeSignals: [],
        healthRecords: [
          { kind: 'PAIN', summary: 'Dor 4/10; piora com: escada', movementTags: ['KNEE'] },
          { kind: 'PAIN', summary: 'Dor 7/10; piora com: corrida', movementTags: ['KNEE'] },
        ],
      },
    });
    expect(painCautionTags(view).get('KNEE')).toEqual({
      severe: true,
      triggerTerms: ['escada', 'corrida'],
    });
  });

  it('o candidato liberado com cautela leva a orientação para os especialistas', () => {
    const view = kneeView('Dor 7/10; tendência IMPROVING');
    const { candidates } = selectStrengthCandidates(view, 'INTERMEDIATE');
    const extensora = candidates.find((c) => c.name === 'Cadeira Extensora (Máquina)');
    expect(extensora?.caution).toBe(
      'joelho com dor: amplitude sem dor, carga moderada, dor no máximo 3/10 durante e no dia seguinte',
    );
    expect(candidates.find((c) => c.muscleGroups[0] === 'peito')?.caution).toBeUndefined();
    expect(
      painCautionOf({ contraindicatedFor: ['SHOULDER'] }, painCautionTags(view)),
    ).toBeUndefined();
  });
});
