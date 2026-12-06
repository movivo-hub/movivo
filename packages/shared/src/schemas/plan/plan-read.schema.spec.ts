import { describe, expect, it } from 'vitest';

import { planPhysiqueSchema, planReadSchema, planStudentSchema } from './plan-read.schema';

const physique = {
  assessedOn: '2026-11-11',
  confidence: 'MEDIUM',
  bodyFatRange: { min: 22, max: 28 },
  previous: { assessedOn: '2026-08-01', bodyFatRange: null },
  muscleGroups: [{ region: 'CHEST', status: 'STRENGTH', note: 'Bom volume.' }],
  notablePosture: [],
  symmetry: null,
  strengths: ['Ombros largos'],
};

describe('leitura do plano para o aluno', () => {
  it('aceita a avaliação física recortada para o aluno', () => {
    expect(planPhysiqueSchema.parse(physique)).toEqual(physique);
    expect(planPhysiqueSchema.safeParse({ ...physique, confidence: 'HIGH' }).success).toBe(false);
  });

  it('aceita a ficha do aluno com campos vazios', () => {
    const empty = {
      fullName: null,
      ageYears: null,
      initialWeightKg: null,
      heightCm: null,
      biologicalSex: null,
    };
    expect(planStudentSchema.parse(empty)).toEqual(empty);
    expect(planStudentSchema.safeParse({ ...empty, ageYears: 30.5 }).success).toBe(false);
  });

  it('usa null para a ficha e a avaliação quando a resposta não as traz', () => {
    const plan = planReadSchema.parse({
      firstName: 'Ana',
      strategy: null,
      milestones: [],
      tasks: [],
      training: null,
      nutrition: null,
    });
    expect(plan.student).toBeNull();
    expect(plan.physique).toBeNull();
  });
});
