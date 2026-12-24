import type {
  BiologicalSex,
  BodyAssessmentResult,
  DeclaredGoal,
  GoalMilestone,
  GoalStrategy,
  HealthRecordKind,
  HealthRecordPayload,
  LifeContext,
  PersonaKey,
  StudentConstraint,
  StudentPreference,
} from '@movivo/shared';

import type { StateContext } from '../../../core/agents/agent-context';
import type { StateSlice } from '../../../core/agents/agent-task';
import type { StudentIdentity } from '../../../core/ai/pii-scrubber';
import { studentNow } from '../../../core/time/student-clock';
import type { CycleView } from '../menstrual-cycle';
import { REALISTIC_NOW, REALISTIC_TIMEZONE, realisticConversation } from './realistic-conversation';
import { REALISTIC_FOLLOW_UP } from './realistic-follow-up';
import { REALISTIC_NUTRITION } from './realistic-nutrition';
import { REALISTIC_TRAINING } from './realistic-training';

interface RealisticStudent {
  identity: Required<StudentIdentity>;
  firstName: string;
  biologicalSex: BiologicalSex;
  heightCm: number;
  cycle: CycleView | null;
}

export const REALISTIC_STUDENTS: Readonly<Record<PersonaKey, RealisticStudent>> = {
  PERSONA_FEMALE: {
    identity: {
      fullName: 'Ana Paula Leite',
      phoneNumber: '+5511900000098',
      email: 'ana.paula.leite@example.com',
    },
    firstName: 'Ana',
    biologicalSex: 'FEMALE',
    heightCm: 165,
    cycle: {
      lastStart: '2026-12-03',
      cycleDay: 14,
      typicalLength: 28,
      phase: 'OVULATORY',
      cyclesLogged: 5,
    },
  },
  PERSONA_MALE: {
    identity: {
      fullName: 'João Pedro Branco',
      phoneNumber: '+5511900000099',
      email: 'joao.pedro.branco@example.com',
    },
    firstName: 'João',
    biologicalSex: 'MALE',
    heightCm: 172,
    cycle: null,
  },
};

const LIFE_CONTEXT = {
  occupationRhythm: 'REGULAR',
  cookingCapacity: 'BASIC',
  mealsOutsideHomePerWeek: 4,
  foodBudgetMonthlyBrl: 1200,
  sleepHoursTypical: 7,
  stressLevel: 'MODERATE',
} satisfies LifeContext;

const DECLARED_GOAL = {
  primary: 'RACE_PREPARATION',
  secondary: ['HYROX_PREPARATION', 'BODY_DEFINITION'],
  emphasis: 'PERFORMANCE',
  targetEvent: {
    kind: 'RUNNING_RACE',
    name: 'Meia Maratona da Cidade',
    date: '2027-04-11',
    distanceMeters: 21_097,
    targetSeconds: 7_200,
  },
  motivation: 'Quero completar a primeira meia em menos de 2 horas sem dor no joelho.',
} satisfies DeclaredGoal;

const GOAL_STRATEGY = {
  title: 'Meia abaixo de 2 horas com força e HYROX de apoio',
  rationale: [
    'A meia de abril é a prioridade; a força protege o joelho operado e sustenta o ritmo no fim da prova.',
    'O HYROX entra uma vez por semana como sessão de corrida comprometida, sem competir com o longão.',
    'Recomposição leve: perder gordura sem tirar energia dos tiros e do longão.',
  ],
  energyStrategy: 'RECOMPOSITION',
  modalityFocus: ['RUNNING', 'STRENGTH', 'HYROX'],
  indicators: [
    {
      key: 'half_marathon_pace',
      label: 'Ritmo de prova na meia',
      source: 'TRAINING',
      direction: 'DECREASE',
      unit: 'min/km',
    },
    { key: 'body_weight', label: 'Peso', source: 'BODY', direction: 'DECREASE', unit: 'kg' },
    {
      key: 'weekly_protein',
      label: 'Dias com proteína na meta',
      source: 'NUTRITION',
      direction: 'INCREASE',
    },
  ],
  reviewAfterWeeks: 6,
  openQuestions: [],
  sessionPlan: {
    weekly: 6,
    byModality: [
      { modality: 'RUNNING', sessions: 3 },
      { modality: 'STRENGTH', sessions: 2 },
      { modality: 'HYROX', sessions: 1 },
    ],
    reason: 'Três corridas para a meia, duas de força para o joelho e uma de HYROX por gosto.',
  },
} satisfies GoalStrategy;

const PACE_MILESTONE = {
  indicatorKey: 'half_marathon_pace',
  description: 'Correr 10 km contínuos a 5:40/km',
  condition: { kind: 'AT_MOST', value: 340 },
  dueInWeeks: 8,
} satisfies GoalMilestone;

const AVAILABILITY = [
  {
    kind: 'AVAILABILITY',
    windows: [
      { weekday: 'MON', slot: 'MORNING', maxMinutes: 60 },
      { weekday: 'TUE', slot: 'EVENING', maxMinutes: 60 },
      { weekday: 'THU', slot: 'MORNING', maxMinutes: 75 },
      { weekday: 'FRI', slot: 'EVENING', maxMinutes: 50 },
      { weekday: 'SAT', slot: 'MORNING', maxMinutes: 120 },
      { weekday: 'SUN', slot: 'MORNING', maxMinutes: 45 },
    ],
    variesWeekly: false,
    maxSessionsPerWeek: 6,
  },
] satisfies StudentConstraint[];

const RESTRICTIONS = [
  {
    kind: 'EQUIPMENT',
    available: [
      'halteres até 24 kg',
      'barra e anilhas',
      'kettlebell 16 kg',
      'wall ball 6 kg',
      'sled',
      'remo ergômetro',
      'esteira',
    ],
  },
  {
    kind: 'DIETARY_RESTRICTION',
    restriction: 'LACTOSE_FREE',
    description: 'Intolerância leve; usa versões sem lactose de leite, iogurte e queijo.',
  },
] satisfies StudentConstraint[];

const PREFERENCES = [
  {
    domain: 'FOOD',
    key: 'batata-doce',
    value: 'DISLIKES',
    strength: 'STRONG',
    origin: 'DECLARED',
    confidence: 95,
  },
  {
    domain: 'SCHEDULE',
    key: 'treino_de_manha',
    value: 'LIKES',
    strength: 'FLEXIBLE',
    origin: 'OBSERVED',
    confidence: 70,
  },
  {
    domain: 'COMMUNICATION',
    key: 'formato',
    value: 'mensagens diretas com números',
    strength: 'STRONG',
    origin: 'DECLARED',
    confidence: 90,
  },
  {
    domain: 'EXERCISE',
    key: 'agachamento_profundo',
    value: 'DISLIKES',
    strength: 'FLEXIBLE',
    origin: 'DECLARED',
    confidence: 80,
  },
] satisfies StudentPreference[];

const BODY = {
  WEIGHT: { latest: 62.4, on: '2026-12-16', previous: 63.1 },
  WAIST: { latest: 71, on: '2026-12-16', previous: 72 },
  HIP: { latest: 96, on: '2026-12-09', previous: 97 },
};

const PHYSIQUE = {
  muscleGroups: [
    {
      region: 'GLUTES',
      status: 'TO_DEVELOP',
      note: 'Glúteo médio pede mais volume para estabilizar o joelho direito',
    },
    { region: 'QUADS', status: 'BALANCED', note: 'Quadríceps simétricos na vista frontal' },
    { region: 'BACK', status: 'STRENGTH', note: 'Costas bem desenvolvidas para a corrida' },
  ],
  posture: [
    {
      region: 'KNEES',
      finding: 'Leve valgo do joelho direito na vista frontal',
      degree: 'MILD',
      seenIn: ['FRONT'],
    },
  ],
  symmetry: 'Boa simetria entre os lados, com leve diferença de volume na coxa direita.',
  strengths: ['Postura de tronco estável', 'Boa definição de abdômen'],
  attentionPoints: ['Valgo leve no joelho direito', 'Glúteo médio pouco ativo'],
} satisfies BodyAssessmentResult['physique'];

const BODY_COMPOSITION = {
  assessedOn: '2026-12-01',
  bodyFatRangePercent: { min: 22, max: 25 },
  confidence: 'MEDIUM',
  comparisonWithPrevious: 'Cintura mais marcada e mais definição de ombros que em outubro.',
  observations: ['Valgo leve no joelho direito; conferir na reavaliação.'],
  previousBodyFatRangePercent: { min: 24, max: 27 },
  muscleGroups: PHYSIQUE.muscleGroups,
  posture: PHYSIQUE.posture,
  symmetry: PHYSIQUE.symmetry,
  strengths: PHYSIQUE.strengths,
  attentionPoints: PHYSIQUE.attentionPoints,
};

const ADHERENCE = {
  windowDays: 28,
  planned: 22,
  done: 18,
  missed: 3,
  rate: 0.82,
  keySessionsPlanned: 8,
  keySessionsDone: 7,
};

const KNEE_INJURY = {
  summary: 'Lesão no menisco do joelho direito em 2023, já liberado pelo ortopedista',
  region: 'joelho direito',
  movementTags: ['agachamento profundo', 'saltos'],
  guidance: 'Amplitude controlada no agachamento e progressão gradual de saltos.',
  onDate: '2023-05-10',
} satisfies HealthRecordPayload;

const PHYSIO_GUIDANCE = {
  summary: 'Fisioterapeuta orientou fortalecimento de glúteo médio duas vezes por semana.',
  onDate: '2023-08-02',
} satisfies HealthRecordPayload;

const KNEE_PAIN = {
  summary: 'Dor 2 de 10 no joelho direito depois do intervalado de 14/12/2026, sem inchaço.',
  region: 'joelho direito',
  followUp: { intensity: 2, on: '2026-12-16' },
} satisfies HealthRecordPayload;

const HEALTH_RECORDS: ({ kind: HealthRecordKind } & HealthRecordPayload)[] = [
  { kind: 'INJURY', ...KNEE_INJURY },
  { kind: 'PROFESSIONAL_GUIDANCE', ...PHYSIO_GUIDANCE },
  { kind: 'PAIN', ...KNEE_PAIN },
];

const RECENT_DECISIONS = [
  {
    actionType: 'SHORTEN_SESSION',
    verdict: 'EXECUTE',
    expectedOutcome: 'Manter a força com menos fadiga em semana de sono curto.',
    decidedAt: new Date('2026-12-15T09:22:00.000Z'),
  },
  {
    actionType: 'SUBSTITUTE_EXERCISE',
    verdict: 'EXECUTE',
    expectedOutcome: 'Trocar o agachamento livre profundo pelo búlgaro com amplitude controlada.',
    decidedAt: new Date('2026-11-30T14:05:00.000Z'),
  },
];

export function realisticSlices(persona: PersonaKey) {
  const student = REALISTIC_STUDENTS[persona];
  return {
    identity: {
      ageYears: 35,
      biologicalSex: student.biologicalSex,
      heightCm: student.heightCm,
      timezone: REALISTIC_TIMEZONE,
      lifeContext: LIFE_CONTEXT,
    },
    goals: {
      goalId: '3b7c9e2a-1d4f-4c8b-a6e5-0f2d8c1b9a71',
      declared: DECLARED_GOAL,
      strategy: GOAL_STRATEGY,
      startedOn: '2026-10-26',
      reviewOn: '2026-12-21',
      milestones: [
        { ordinal: 1, milestone: PACE_MILESTONE, dueOn: '2026-12-21', status: 'PENDING' },
      ],
      currentTasks: [
        {
          kind: 'COMPLETE_KEY_SESSION',
          title: 'Fazer o longão de 16 km no sábado',
          target: 1,
          progress: 0,
          status: 'OPEN',
          windowEnd: '2026-12-20',
        },
        {
          kind: 'HIT_PROTEIN',
          title: 'Bater 125 g de proteína em 5 dias',
          target: 5,
          progress: 2,
          status: 'OPEN',
          windowEnd: '2026-12-20',
        },
      ],
    },
    availability: AVAILABILITY,
    restrictions: RESTRICTIONS,
    preferences: PREFERENCES,
    training: REALISTIC_TRAINING,
    nutrition: REALISTIC_NUTRITION,
    body: BODY,
    bodyComposition: BODY_COMPOSITION,
    adherence: ADHERENCE,
    safety: { activeSignals: [], healthConsent: true, healthRecords: HEALTH_RECORDS },
    recentDecisions: RECENT_DECISIONS,
    cycle: student.cycle,
    conversation: { turns: realisticConversation(student.firstName) },
    conversationWindow: {
      turns: realisticConversation(student.firstName),
      summary: 'Na semana passada combinamos treinar antes do trabalho.',
    },
    ...REALISTIC_FOLLOW_UP,
  } satisfies Record<StateSlice, unknown>;
}

export function realisticStateContext(persona: PersonaKey): StateContext {
  return {
    slices: realisticSlices(persona),
    version: 41,
    identity: REALISTIC_STUDENTS[persona].identity,
    now: studentNow(REALISTIC_NOW, REALISTIC_TIMEZONE),
  };
}
