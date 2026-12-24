import { describe, expect, it } from 'vitest';

import { EXERCISE_CATALOG } from '../catalog/exercises/exercise-catalog';
import {
  isShortAnswer,
  matchPlanExercise,
  namedTarget,
  resolveRequestedTarget,
  type PlanExercise,
} from './swap-resolution';

const byName = (name: string) => {
  const found = EXERCISE_CATALOG.find((e) => e.name === name);
  if (!found) throw new Error(`exercício ${name} não está no catálogo`);
  return found;
};
const plan = (names: string[]): PlanExercise[] =>
  names.map((name) => ({ planSessionKey: 'A', exerciseId: byName(name).id, name }));

const GYM = { level: 'AVANCADO', location: 'FULL_GYM', equipment: [], injuryTags: [] } as const;

describe('exercício do plano citado pelo aluno', () => {
  const session = plan([
    'Leg Press 45º (Máquina)',
    'Cadeira Flexora (Máquina)',
    'Elevação Pélvica (Máquina)',
    'Levantamento Terra Romeno (Halter)',
  ]);

  it.each([
    ['leg 45', 'Leg Press 45º (Máquina)'],
    ['Leh press', 'Leg Press 45º (Máquina)'],
    ['a flexora', 'Cadeira Flexora (Máquina)'],
    ['o terra', 'Levantamento Terra Romeno (Halter)'],
    ['elevação pélvica na máquina', 'Elevação Pélvica (Máquina)'],
  ])('"%s" → %s', (mention, expected) => {
    const match = matchPlanExercise(mention, session);
    expect(match.kind).toBe('HIT');
    expect(match.kind === 'HIT' && match.item.name).toBe(expected);
  });

  it('o que não está no plano não vira acerto por uma palavra genérica', () => {
    expect(matchPlanExercise('agachamento no smith', session).kind).toBe('NONE');
    expect(matchPlanExercise('rosca scott máquina', session).kind).toBe('NONE');
  });

  it('modificador sozinho não identifica o exercício (bateria 2, Gisele)', () => {
    const gisele = plan([
      'Elevação Lateral (Halter)',
      'Coice no Cabo em Pé',
      'Cadeira Flexora (Máquina)',
    ]);
    expect(matchPlanExercise('flexão lateral', gisele).kind).toBe('NONE');
    const flexora = matchPlanExercise('flexora em pé', gisele);
    expect(flexora.kind === 'HIT' && flexora.item.name).toBe('Cadeira Flexora (Máquina)');
    expect(matchPlanExercise('a lateral', gisele).kind).toBe('HIT');
  });

  it('dois exercícios igualmente citados: pergunta qual', () => {
    const two = plan(['Levantamento Terra Romeno (Halter)', 'Levantamento Terra Romeno (Smith)']);
    const match = matchPlanExercise('terra romeno', two);
    expect(match.kind).toBe('AMBIGUOUS');
  });
});

describe('exercício pedido pelo aluno no lugar', () => {
  it('stiff no lugar da mesa flexora: aceito (mesma musculatura, outro padrão)', () => {
    const from = byName('Mesa Flexora (Máquina)');
    const result = resolveRequestedTarget('stiff', from, EXERCISE_CATALOG, GYM);
    expect(result.kind).toBe('OK');
    expect(result.kind === 'OK' && result.exercise.muscleGroups).toContain('posterior de coxa');
  });

  it('pedido que trabalha outra musculatura não é aceito como troca', () => {
    const from = byName('Mesa Flexora (Máquina)');
    const result = resolveRequestedTarget('supino', from, EXERCISE_CATALOG, GYM);
    expect(result.kind).toBe('DIFFERENT_MUSCLE');
  });

  it('pedido contraindicado para o aluno não é aceito', () => {
    const from = byName('Leg Press 45º (Máquina)');
    const knee = { ...GYM, injuryTags: ['KNEE'] as const };
    const lunge = resolveRequestedTarget('afundo', from, EXERCISE_CATALOG, {
      ...knee,
      injuryTags: [...knee.injuryTags],
    });
    expect(lunge.kind).not.toBe('OK');
  });

  it('pedido com "cadeira" não vira outra cadeira (bateria 2: "Você pediu Cadeira Abdutora")', () => {
    const result = resolveRequestedTarget(
      'cadeira flexora unilateral',
      byName('Coice no Cabo em Pé'),
      EXERCISE_CATALOG,
      GYM,
    );
    expect(result.kind === 'OK' ? result.exercise.name : '').not.toMatch(/Abdutora/);
  });

  it('o que não existe no catálogo é dito como tal', () => {
    const from = byName('Mesa Flexora (Máquina)');
    expect(resolveRequestedTarget('xyzabc', from, EXERCISE_CATALOG, GYM).kind).toBe('NOT_FOUND');
  });
});

describe('resposta à pergunta de alcance', () => {
  it('só mensagem curta conta', () => {
    expect(isShortAnswer('Protocolo')).toBe(true);
    expect(
      isShortAnswer(
        'Seria mais o treino de quadríceps, quarta que vem queria junto com o protocolo as cargas',
      ),
    ).toBe(false);
  });
});

describe('exercício pedido pelo aluno', () => {
  it('só vale quando ele deu um nome', () => {
    expect(namedTarget(' cadeira flexora ')).toBe('cadeira flexora');
    for (const vague of [
      'outro que não incomode',
      'um parecido',
      'qualquer um',
      'Algo mais leve',
    ]) {
      expect(namedTarget(vague)).toBeNull();
    }
    expect(namedTarget(null)).toBeNull();
  });
});
