import { describe, expect, it } from 'vitest';

import type { CycleReassessmentAnswers } from '@movivo/shared';

import { professionalInstructionSchema } from '../planning/tasks/common';
import type { CycleReview } from './reassessment-tasks';
import { renewalOf } from './renewal-instructions';
import { NO_STUDENT_CHANGES } from './student-changes';

const answers: CycleReassessmentAnswers = {
  measurements: [],
  phase: {
    overall: 4,
    trainingLoad: 'TOO_EASY',
    foodPlanFit: 3,
    energy: 3,
    sleep: 2,
    stress: 4,
    recovery: 3,
  },
  whatWorked: 'Treino de manhã',
  whatDidNot: 'Jantar fora de casa',
  routine: {
    changed: true,
    daysPerWeek: 3,
    sessionMinutes: 45,
    notes: 'Mudei de turno',
    weekdays: ['MON', 'WED', 'FRI'],
    slot: 'EVENING',
  },
  goals: { stillTheSame: false, notes: 'Quero correr 10 km' },
  health: { newPainOrInjury: false, newCondition: false, notes: '' },
  nutrition: { difficulties: 'Pouco tempo para cozinhar', newRestrictions: '' },
  freeText: '',
};

const review: CycleReview = {
  summary: 'Ciclo consistente, com 85% das sessões feitas e carga bem tolerada pelo aluno.',
  achievements: ['85% das sessões feitas'],
  gaps: [],
  comparison: [],
  goalStatus: 'CHANGED',
  nextCycle: {
    training: {
      mesocycle: 'STRENGTH',
      focus: 'Base aeróbia somada à força, rumo aos 10 km',
      volume: 'INCREASE',
      changes: ['Incluir duas corridas leves por semana'],
      includeDeloadMesocycle: false,
    },
    nutrition: {
      focus: 'Refeições práticas e boa ingestão de fibras',
      energy: 'MAINTAIN',
      healthFocus: ['ferro', 'fibras'],
      changes: [],
    },
  },
  professionalFlags: ['Sono médio baixo no ciclo'],
  studentChanges: NO_STUDENT_CHANGES,
};

describe('renewalOf', () => {
  const renewal = renewalOf(review, answers);

  it('o briefing de treino leva foco, volume, rotina nova e objetivo novo', () => {
    expect(renewal.trainingInstruction).toContain('Base aeróbia');
    expect(renewal.trainingInstruction).toContain('aumentar o volume');
    expect(renewal.trainingInstruction).toContain('treina segunda, quarta, sexta');
    expect(renewal.trainingInstruction).toContain('O objetivo mudou: Quero correr 10 km');
    expect(renewal.trainingInstruction).toContain('Não incluir semana leve');
  });

  it('o briefing alimentar prioriza saúde e dificuldades relatadas', () => {
    expect(renewal.nutritionInstruction).toContain('ferro; fibras');
    expect(renewal.nutritionInstruction).toContain('Pouco tempo para cozinhar');
  });

  it('semana de recuperação só quando a análise pede', () => {
    const withDeload = renewalOf(
      {
        ...review,
        nextCycle: {
          ...review.nextCycle,
          training: { ...review.nextCycle.training, includeDeloadMesocycle: true },
        },
      },
      answers,
    );
    expect(withDeload.trainingInstruction).toContain('mesociclo de recuperação');
  });

  it('o mesociclo escolhido na reavaliação vai ao planejador e ao briefing', () => {
    expect(renewal.trainingMesocycle).toBe('STRENGTH');
    expect(renewal.trainingInstruction).toContain('Mesociclo: Força.');
  });

  it('análise salva antes do mesociclo existir deixa a escolha para o planejador', () => {
    const { mesocycle: _omitted, ...legacy } = review.nextCycle.training;
    const old = renewalOf(
      { ...review, nextCycle: { ...review.nextCycle, training: legacy as never } },
      answers,
    );
    expect(old.trainingMesocycle).toBeUndefined();
    expect(old.trainingInstruction).not.toContain('Mesociclo:');
  });

  it('dor nova entra no treino, e condição nova entra também na alimentação', () => {
    const pain = renewalOf(review, {
      ...answers,
      health: { newPainOrInjury: true, newCondition: false, notes: 'Incômodo no joelho' },
    });
    expect(pain.trainingInstruction).toContain('dor ou lesão nova: Incômodo no joelho');
    expect(pain.nutritionInstruction).not.toContain('Incômodo no joelho');

    const both = renewalOf(review, {
      ...answers,
      health: { newPainOrInjury: true, newCondition: true, notes: '' },
    });
    const line = 'dor ou lesão nova e condição de saúde ou medicação nova: sem detalhes';
    expect(both.trainingInstruction).toContain(line);
    expect(both.nutritionInstruction).toContain(line);
  });

  it('objetivo novo sem detalhe manda ler o relato', () => {
    const vague = renewalOf(review, { ...answers, goals: { stillTheSame: false, notes: '' } });
    expect(vague.trainingInstruction).toContain('O objetivo mudou: ver relato do aluno.');
  });

  it('sem resposta, o ciclo usa só os dados e a Fila fica sabendo', () => {
    const silent = renewalOf(review, null);
    expect(silent.trainingInstruction).toContain('Base aeróbia');
    for (const text of [silent.trainingInstruction, silent.nutritionInstruction]) {
      expect(text).not.toMatch(/Rotina mudou|O objetivo mudou|Percepção|relatadas|contou/);
    }
    expect(silent.notes[1]).toContain('não respondeu a reavaliação');
  });

  it('o briefing mais longo possível cabe na orientação que os agentes recebem', () => {
    const long = (size: number) => 'a'.repeat(size);
    const { training, nutrition } = review.nextCycle;
    const largest = renewalOf(
      {
        ...review,
        nextCycle: {
          training: { ...training, focus: long(300), changes: Array(5).fill(long(240)) },
          nutrition: {
            ...nutrition,
            focus: long(300),
            healthFocus: Array(5).fill(long(120)),
            changes: Array(5).fill(long(240)),
          },
        },
      },
      {
        ...answers,
        routine: { ...answers.routine, notes: long(400) },
        goals: { stillTheSame: false, notes: long(400) },
        health: { newPainOrInjury: true, newCondition: true, notes: long(500) },
        nutrition: { difficulties: long(500), newRestrictions: long(300) },
      },
    );
    for (const text of [largest.trainingInstruction, largest.nutritionInstruction]) {
      expect(professionalInstructionSchema.safeParse(text).success).toBe(true);
    }
  });

  it('as notas da Fila trazem o resumo e os pontos de atenção', () => {
    expect(renewal.notes[0]).toContain('Ciclo consistente');
    expect(renewal.notes).toContain('Atenção do especialista: Sono médio baixo no ciclo');
  });
});
