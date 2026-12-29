import { describe, expect, it } from 'vitest';

import type { ModalityExperience, TrainingVenue } from '@movivo/shared';

import type { HybridRules } from './calc/params';
import {
  catalogProfileOf,
  externalSessionsOf,
  fallbackSessionPlan,
  mesocycleOf,
  strengthPhasesOf,
  sessionLimitsOf,
  venueOf,
} from './inputs';
import { parseStateView } from './state-view';

const strength: ModalityExperience = {
  modality: 'STRENGTH',
  level: 'INTERMEDIATE',
  wantsToStart: false,
};

const viewOf = (venues: TrainingVenue[], modalities: ModalityExperience[] = [strength]) =>
  parseStateView({
    availability: [
      {
        kind: 'AVAILABILITY',
        windows: ['MON', 'TUE', 'WED', 'THU', 'FRI'].map((weekday) => ({
          weekday,
          slot: 'EVENING',
          maxMinutes: 60,
        })),
        variesWeekly: false,
        maxSessionsPerWeek: 3,
      },
    ],
    training: {
      venues,
      modalities,
      externalSports: [
        {
          sport: 'MARTIAL_ARTS',
          label: 'Jiu-jitsu',
          sessionsPerWeek: 3,
          minutesPerSession: 60,
          typicalRpe: 7,
          fixedDays: ['MON', 'WED', 'FRI'],
        },
      ],
    },
  });

describe('local por modalidade', () => {
  it('perfil antigo: a ordem dos cliques não decide o local da musculação', () => {
    const view = viewOf(['OUTDOOR', 'FULL_GYM']);
    expect(venueOf(view, 'STRENGTH')).toBe('FULL_GYM');
    expect(catalogProfileOf(view).location).toBe('FULL_GYM');
    expect(venueOf(view, 'RUNNING')).toBe('OUTDOOR');
  });

  it('o local escolhido para a modalidade vale', () => {
    const view = viewOf(['OUTDOOR', 'FULL_GYM'], [{ ...strength, venue: 'HOME' }]);
    expect(venueOf(view, 'STRENGTH')).toBe('HOME');
    expect(catalogProfileOf(view).location).toBe('HOME');
  });
});

const rules = (over: Partial<HybridRules> = {}): HybridRules => ({
  hoursBetweenHeavyLowerAndIntenseRun: 24,
  allowTwoSessionsSameDay: true,
  minRestDaysPerWeek: 1,
  acuteChronicMax: null,
  weeklyLoadIncreaseMaxPct: null,
  ...over,
});

describe('esporte externo informado em "Outro"', () => {
  const other = {
    sport: 'OTHER' as const,
    label: 'Escalada',
    sessionsPerWeek: 2,
    minutesPerSession: 90,
    typicalRpe: 6,
    fixedDays: ['TUE' as const],
  };

  it('a sessão do plano leva o esporte que o aluno digitou, com carga e dia fixo', () => {
    const base = viewOf(['FULL_GYM']);
    const view = { ...base, training: { ...base.training, externalSports: [other] } };
    const { sessions, fixedDays } = externalSessionsOf(view);
    expect(sessions).toHaveLength(1);
    expect(sessions[0]).toMatchObject({
      key: 'EXT_1',
      title: 'Escalada',
      weeklyFrequency: 2,
      estimatedMinutes: 90,
      estimatedRpe: 6,
      content: { modality: 'EXTERNAL_SPORT', sport: 'OTHER', label: 'Escalada' },
    });
    expect(fixedDays).toEqual({ EXT_1: ['TUE'] });
  });
});

describe('teto de sessões por semana', () => {
  it('parte dos dias que o aluno pode treinar (a vista tem 5), não do número que ele escolheu', () => {
    const limits = sessionLimitsOf(viewOf(['FULL_GYM']), rules());
    expect(limits).toMatchObject({ availableDays: 5, maxTrainingDays: 5, minRestDays: 1 });
  });

  it('reserva o descanso mínimo: com 7 dias livres treina no máximo 6', () => {
    const view = parseStateView({
      availability: [
        {
          kind: 'AVAILABILITY',
          windows: ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'].map((weekday) => ({
            weekday,
            slot: 'MORNING',
            maxMinutes: 60,
          })),
          variesWeekly: false,
          maxSessionsPerWeek: 7,
        },
      ],
      training: { venues: ['FULL_GYM'], modalities: [strength], externalSports: [] },
    });
    expect(sessionLimitsOf(view, rules({ allowTwoSessionsSameDay: false }))).toMatchObject({
      maxTrainingDays: 6,
      maxSessions: 12,
      minutesPerSession: 60,
    });
  });

  it('o teto conta a sessão combinada: até duas sessões por dia de treino, com ou sem sessão dupla', () => {
    const view = viewOf(['FULL_GYM']);
    expect(sessionLimitsOf(view, rules({ allowTwoSessionsSameDay: false })).maxSessions).toBe(10);
    expect(sessionLimitsOf(view, rules()).maxSessions).toBe(10);
  });
});

describe('frequência de respaldo', () => {
  it('divide por igual, com a sobra para a modalidade mais prioritária', () => {
    const plan = fallbackSessionPlan(viewOf(['FULL_GYM']), ['STRENGTH', 'RUNNING'], rules());
    expect(plan.weekly).toBe(3);
    expect(plan.byModality).toEqual([
      { modality: 'STRENGTH', sessions: 2 },
      { modality: 'RUNNING', sessions: 1 },
    ]);
  });
});

describe('mesociclo do bloco de musculação', () => {
  it('iniciante ou quem não treina hoje entra em Adaptação', () => {
    expect(mesocycleOf({ goal: 'HYPERTROPHY', beginner: true, previous: null })).toBe('ADAPTATION');
  });

  it('depois de um ciclo na MOVIVO, segue para o mesociclo do objetivo', () => {
    expect(mesocycleOf({ goal: 'HYPERTROPHY', beginner: true, previous: 'ADAPTATION' })).toBe(
      'HYPERTROPHY',
    );
    expect(mesocycleOf({ goal: 'STRENGTH', beginner: false, previous: null })).toBe('STRENGTH');
  });

  it('a escolha da reavaliação do ciclo prevalece', () => {
    expect(
      mesocycleOf({
        goal: 'HYPERTROPHY',
        beginner: false,
        previous: 'HYPERTROPHY',
        chosen: 'DELOAD',
      }),
    ).toBe('DELOAD');
  });

  it('a fase gravada leva o mesociclo, o nome e as semanas da Metodologia; a IA só dá o foco', () => {
    const phases = strengthPhasesOf({ phase: 'HYPERTROPHY', weeksInBlock: 5 }, [
      { name: 'Acúmulo', focus: 'Volume progressivo', weeks: 9, endsWithDeload: true },
      { name: 'Extra', focus: 'Outro', weeks: 2, endsWithDeload: false },
    ]);
    expect(phases).toEqual([
      {
        mesocycle: 'HYPERTROPHY',
        name: 'Hipertrofia',
        focus: 'Volume progressivo',
        weeks: 5,
        endsWithDeload: true,
      },
    ]);
  });

  it('periodização em blocos pedida pelo aluno ou pela equipe fica como foi montada', () => {
    const asked = {
      phase: 'HYPERTROPHY' as const,
      weeksInBlock: 6,
      professionalInstruction: 'Blocos de 3 semanas: força, estabilidade.',
    };
    const block = (name: string, weeks: number) => ({
      name,
      focus: `Foco em ${name}`,
      weeks,
      endsWithDeload: false,
    });
    const blocks = [block('Força', 3), block('Estabilidade', 3)];
    expect(strengthPhasesOf(asked, blocks)).toEqual(
      blocks.map((phase) => ({ ...phase, mesocycle: 'HYPERTROPHY' })),
    );
    const collapsed = [
      [block('Força', 5), block('Recuperação', 1)],
      [block('Força', 8), block('Estabilidade', 8)],
      Array.from({ length: 7 }, (_, i) => block(`Bloco ${i}`, 2)),
      [block('Força', 3)],
      [],
    ];
    for (const drafted of collapsed) {
      expect(strengthPhasesOf(asked, drafted).map((phase) => phase.weeks)).toEqual([6]);
    }
  });

  it('o plano ativo informa o mesociclo atual', () => {
    const view = parseStateView({
      training: {
        modalities: [strength],
        activePlan: { phases: [{ name: 'Adaptação', mesocycle: 'ADAPTATION', weeks: 3 }] },
      },
    });
    expect(view.training.activeMesocycle).toBe('ADAPTATION');
    expect(viewOf(['FULL_GYM']).training.activeMesocycle).toBeNull();
  });
});
