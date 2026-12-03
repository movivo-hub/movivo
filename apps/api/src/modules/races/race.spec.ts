import { describe, expect, it } from 'vitest';

import type { DeclaredGoal, RaceAssessment, RaceDetails } from '@movivo/shared';

import { goalWithRace } from './race-goal';
import { detailsFrom, nextStepsFor, questionsFor } from './race.service';
import type { RaceIntakeOutput } from './race-tasks';

const intake = (race: Partial<RaceIntakeOutput['race']>): RaceIntakeOutput => ({
  action: 'REGISTER',
  raceId: null,
  race: {
    kind: null,
    name: null,
    date: null,
    distanceMeters: null,
    goalType: null,
    targetSeconds: null,
    startTime: null,
    climate: null,
    elevationGainMeters: null,
    secondary: false,
    ...race,
  },
  reference: null,
  weeklyKm: null,
  longestRunKm: null,
  bodyMassKg: null,
  resultSeconds: null,
  reply: '',
});

const details: RaceDetails = {
  kind: 'ROAD_RUN',
  name: 'Meia do Rio',
  date: '2027-06-13',
  distanceMeters: 21_097,
  goalType: 'TIME',
  declaredTargetSeconds: 5_400,
};

const assessment = {
  recommendedTargetSeconds: 9_540,
  gaps: [
    { key: 'WEEKLY_VOLUME', importance: 'ESSENTIAL', collectBy: 'ASK', label: 'x' },
    { key: 'BODY_WEIGHT', importance: 'ESSENTIAL', collectBy: 'CHECK_IN', label: 'x' },
    { key: 'RACE_CONDITIONS', importance: 'USEFUL', collectBy: 'ASK', label: 'x' },
    { key: 'RECENT_PERFORMANCE', importance: 'ESSENTIAL', collectBy: 'TEST_SESSION', label: 'x' },
  ],
} as unknown as RaceAssessment;

describe('cadastro da prova pelo WhatsApp', () => {
  it('junta a mensagem com o rascunho da conversa anterior', () => {
    const merged = detailsFrom(intake({ date: '2027-06-13' }), {
      distanceMeters: 21_097,
      targetSeconds: 5_400,
      name: 'Meia do Rio',
    });
    expect(merged).toMatchObject({
      date: '2027-06-13',
      distanceMeters: 21_097,
      goalType: 'TIME',
      declaredTargetSeconds: 5_400,
    });
  });

  it('sem data não há prova', () => {
    expect(detailsFrom(intake({ distanceMeters: 10_000 }), {})).toBeNull();
  });

  it('pergunta no máximo duas coisas, as essenciais primeiro', () => {
    expect(questionsFor(assessment)).toEqual([
      'Quantos km você corre por semana hoje?',
      'Qual é o seu peso atual?',
    ]);
  });

  it('diz o que acontece agora: plano refeito, suplementação em 24 h e teste de calibração', () => {
    const steps = nextStepsFor({ assessment, primary: true, goalUpdated: true, clinical: false });
    expect(steps.join(' ')).toMatch(/refazer o seu plano/);
    expect(steps.join(' ')).toMatch(/24 h/);
    expect(steps.join(' ')).toMatch(/teste de 3 a 5 km/);
  });
});

describe('prova no objetivo do aluno', () => {
  const declared: DeclaredGoal = {
    primary: 'HYPERTROPHY',
    secondary: ['HEALTH'],
    emphasis: 'BALANCED',
  };

  it('objetivo de musculação continua principal; a prova entra como secundário com a meta realista', () => {
    const goal = goalWithRace(declared, details, assessment);
    expect(goal.primary).toBe('HYPERTROPHY');
    expect(goal.secondary[0]).toBe('RACE_PREPARATION');
    expect(goal.targetEvent).toMatchObject({ kind: 'RUNNING_RACE', targetSeconds: 9_540 });
  });

  it('objetivo geral dá lugar à prova como principal', () => {
    const goal = goalWithRace({ ...declared, primary: 'CONDITIONING' }, details, assessment);
    expect(goal.primary).toBe('RACE_PREPARATION');
    expect(goal.secondary).toContain('CONDITIONING');
  });

  it('cancelar tira a prova do objetivo', () => {
    const withRace = goalWithRace({ ...declared, primary: 'CONDITIONING' }, details, assessment);
    const without = goalWithRace(withRace, null, null);
    expect(without.targetEvent).toBeUndefined();
    expect(without.primary).toBe('RUNNING_PERFORMANCE');
    expect(without.secondary).not.toContain('RACE_PREPARATION');
  });
});
