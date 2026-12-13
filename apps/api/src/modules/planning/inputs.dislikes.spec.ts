import { describe, expect, it } from 'vitest';

import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import {
  dislikedFromNotes,
  selectCardioCandidates,
  selectStrengthCandidates,
  viableStrengthExercises,
} from './inputs';
import { painCautionOf, painCautionTags } from './calc/pain-caution';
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

  it('"agachamento, menos o smith" exclui agachamentos e mantém o smith', () => {
    const excluded = names(
      dislikedFromNotes(viewWithNote('Prefere evitar: agachamento, menos o smith.')),
    );
    expect(excluded.some((n) => /^Agachamento/.test(n ?? ''))).toBe(true);
    expect(excluded.some((n) => /Smith/.test(n ?? ''))).toBe(false);
  });

  it('sem nota, nada excluído', () => {
    expect(dislikedFromNotes(parseStateView({})).size).toBe(0);
  });
});

describe('dor da anamnese: o exercício fica, com cautela; sai só o que o aluno disse que piora', () => {
  const painView = (
    tag: string,
    summary: string,
    extra: { kind: string; summary: string; movementTags?: string[]; guidance?: string }[] = [],
    guidance?: string,
  ) =>
    parseStateView({
      safety: {
        activeSignals: [],
        healthRecords: [
          { kind: 'PAIN', summary, movementTags: [tag], ...(guidance ? { guidance } : {}) },
          ...extra,
        ],
      },
      training: {
        modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
        venues: [],
      },
    });
  const viable = (view: ReturnType<typeof parseStateView>) =>
    viableStrengthExercises(view, 'INTERMEDIATE');
  const groupsOf = (view: ReturnType<typeof parseStateView>) =>
    new Set(viable(view).map((e) => e.muscleGroups[0]));
  const namesOf = (view: ReturnType<typeof parseStateView>) => viable(view).map((e) => e.name);

  it('ombro com dor na elevação lateral: só a elevação lateral sai; desenvolvimento fica com cautela', () => {
    const view = painView(
      'SHOULDER',
      'Dor 6/10; tendência STABLE; piora com: Elevação lateral, na região lateral do braço.',
    );
    const names = namesOf(view);
    expect(names.some((n) => /^Elevação Lateral/.test(n))).toBe(false);
    expect(viable(view).some((e) => e.pattern === 'VERTICAL_PUSH')).toBe(true);
    expect(groupsOf(view).has('peito')).toBe(true);
  });

  it('dor forte não apaga a região: ombro 8/10 continua com peito e ombro', () => {
    const groups = groupsOf(painView('SHOULDER', 'Dor 8/10; tendência STABLE'));
    expect(groups.has('peito')).toBe(true);
    expect(groups.has('ombro')).toBe(true);
  });

  it('condromalácia 7/10: quadríceps e posterior ficam; saem leg press, hack e búlgaro que a aluna citou', () => {
    const view = painView(
      'KNEE',
      'Dor 7/10; tendência IMPROVING; piora com: Quando a amplitude tá mt alta... ou repetições com carga mt alta e mais de 12reps, leg press e hack',
      [],
      'Corrida, leg press e agachamentos mt intensos, hack tbm, mas nada mt restritivo, búlgaro tbm',
    );
    const groups = groupsOf(view);
    expect(groups.has('quadríceps')).toBe(true);
    expect(groups.has('posterior de coxa')).toBe(true);
    const names = namesOf(view);
    expect(names).toContain('Cadeira Extensora (Máquina)');
    expect(names).toContain('Agachamento na Caixa (Barra)');
    expect(names).toContain('Mesa Flexora (Máquina)');
    expect(
      names.filter((n) => /^(Leg Press|Agachamento Hack|Agachamento Búlgaro)/.test(n)),
    ).toEqual([]);
  });

  it('condromalácia com exceção: o leg press horizontal que a aluna liberou fica, o 45 e o hack saem', () => {
    const view = painView(
      'KNEE',
      'Dor 7/10; tendência IMPROVING; piora com: Quando a amplitude tá mt alta... ou repetições com carga mt alta e mais de 12reps, leg press e hack dão mt dor tbm, menos o leg horiontal',
      [],
      'Corrida, leg press e agachamentos mt intensos, hack tbm, mas nada mt restritivo, búlgaro tbm',
    );
    const ids = viable(view).map((e) => e.id);
    expect(ids).toContain('leg_press_horizontal_maquina');
    expect(ids).not.toContain('leg_press_45_maquina');
    expect(ids).not.toContain('agachamento_hack_maquina');
    expect(painCautionTags(view).get('KNEE')?.exceptions).toEqual([['leg', 'horiontal']]);
  });

  it('cirurgia ou lesão registrada na região continua tirando os exercícios dela', () => {
    const view = painView('KNEE', 'Dor 5/10; tendência STABLE', [
      { kind: 'SURGERY', summary: 'Cirurgia no joelho', movementTags: ['KNEE'] },
    ]);
    expect(groupsOf(view).has('quadríceps')).toBe(false);
  });

  it('o candidato da região com dor leva a dose de cautela para os especialistas', () => {
    const view = painView('KNEE', 'Dor 7/10; tendência IMPROVING');
    const { candidates } = selectStrengthCandidates(view, 'INTERMEDIATE');
    expect(candidates.find((c) => c.muscleGroups[0] === 'quadríceps')?.caution).toBe(
      'joelho com dor: amplitude sem dor, carga moderada, dor no máximo 3/10 durante e no dia seguinte',
    );
    expect(candidates.find((c) => c.muscleGroups[0] === 'peito')?.caution).toBeUndefined();
  });

  it('dor baixou no acompanhamento (até 3/10): o que piorava volta aos poucos, com dose de reintrodução', () => {
    const record = (intensity: number) =>
      parseStateView({
        safety: {
          activeSignals: [],
          healthRecords: [
            {
              kind: 'PAIN',
              summary: `Dor ${intensity}/10; tendência IMPROVING; piora com: leg press`,
              movementTags: ['KNEE'],
              followUp: { intensity, on: '2026-12-14' },
            },
          ],
        },
        training: {
          modalities: [{ modality: 'STRENGTH', level: 'INTERMEDIATE', venue: 'FULL_GYM' }],
          venues: [],
        },
      });
    const legPress = (view: ReturnType<typeof parseStateView>) =>
      viable(view).find((e) => /^Leg Press/.test(e.name));

    const calm = record(2);
    const back = legPress(calm);
    if (!back) throw new Error('leg press deveria voltar');
    expect(painCautionOf(back, painCautionTags(calm))).toBe(
      'joelho com dor: volta aos poucos: carga leve, poucas séries e amplitude parcial, subindo só se a dor ficar em até 3/10 durante e no dia seguinte',
    );
    const extensora = viable(calm).filter((e) => e.name === 'Cadeira Extensora (Máquina)');
    expect(extensora.map((e) => painCautionOf(e, painCautionTags(calm)))).toEqual([
      expect.stringContaining('carga moderada'),
    ]);

    expect(legPress(record(5))).toBeUndefined();
  });

  it('cardio: sai só o que o aluno disse que piora a dor', () => {
    const base = painView('KNEE', 'Dor 7/10; tendência STABLE');
    const withRun = painView('KNEE', 'Dor 7/10; tendência STABLE; piora com: escada');
    const all = selectCardioCandidates(base, 'INTERMEDIATE').map((c) => c.name);
    const filtered = selectCardioCandidates(withRun, 'INTERMEDIATE').map((c) => c.name);
    expect(all.length).toBeGreaterThan(filtered.length);
    expect(all.some((n) => /Escada/.test(n))).toBe(true);
    expect(filtered.some((n) => /Escada/.test(n))).toBe(false);
  });
});
