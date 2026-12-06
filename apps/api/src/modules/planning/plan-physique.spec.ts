import { describe, expect, it } from 'vitest';

import { planPhysiqueOf } from './plan-physique';

const physique = {
  muscleGroups: [
    { region: 'QUADS', status: 'STRENGTH', note: 'Volume anterior destacado.' },
    { region: 'GLUTES', status: 'NOT_ASSESSABLE', note: 'O short cobre a região.' },
  ],
  posture: [
    {
      region: 'SHOULDERS',
      degree: 'NOTABLE',
      finding: 'O ombro esquerdo parece mais alto.',
      seenIn: ['FRONT'],
    },
    { region: 'FEET', degree: 'MILD', finding: 'Pontas dos pés para fora.', seenIn: ['FRONT'] },
  ],
  symmetry: 'Sem diferenças marcantes de volume.',
  strengths: ['Quadríceps com volume destacado.'],
  attentionPoints: ['Proponho avaliar o controle do tronco.'],
};

describe('planPhysiqueOf', () => {
  it('sem avaliação, não mostra nada', () => {
    expect(planPhysiqueOf([])).toBeNull();
  });

  it('leva ao aluno a avaliação completa, sem o que é escrito para a equipe', () => {
    const result = planPhysiqueOf([
      {
        id: '00000000-0000-4000-8000-000000000001',
        assessedOn: '2026-11-11',
        photoIds: ['a', 'b', 'c', 'd'],
        result: {
          bodyFatRange: { min: 22, max: 28 },
          confidence: 'MEDIUM',
          observationsForProfessional: ['Nota só para a equipe.'],
          limitations: ['Short cobre a pelve.'],
          physique,
        },
      },
      {
        id: '00000000-0000-4000-8000-000000000002',
        assessedOn: '2026-08-01',
        photoIds: [],
        result: { bodyFatRange: { min: 24, max: 30 }, confidence: 'LOW' },
      },
    ]);
    expect(result).toEqual({
      assessedOn: '2026-11-11',
      confidence: 'MEDIUM',
      bodyFatRange: { min: 22, max: 28 },
      previous: { assessedOn: '2026-08-01', bodyFatRange: { min: 24, max: 30 } },
      muscleGroups: [
        { region: 'QUADS', status: 'STRENGTH', note: 'Volume anterior destacado.' },
        { region: 'GLUTES', status: 'NOT_ASSESSABLE', note: 'O short cobre a região.' },
      ],
      posture: physique.posture,
      symmetry: 'Sem diferenças marcantes de volume.',
      strengths: ['Quadríceps com volume destacado.'],
      photoCount: 4,
      comparisonSummary: null,
      limitations: ['Short cobre a pelve.'],
    });
    expect(JSON.stringify(result)).not.toMatch(/Nota só para a equipe|Proponho/);
  });

  it('avaliação antiga, sem físico completo, traz só a gordura', () => {
    const result = planPhysiqueOf([
      {
        id: '00000000-0000-4000-8000-000000000003',
        assessedOn: '2026-06-01',
        photoIds: [],
        result: { bodyFatRange: { min: 18, max: 22 }, confidence: 'LOW' },
      },
    ]);
    expect(result).toMatchObject({
      bodyFatRange: { min: 18, max: 22 },
      previous: null,
      muscleGroups: [],
      posture: [],
      strengths: [],
      symmetry: null,
    });
  });
});
