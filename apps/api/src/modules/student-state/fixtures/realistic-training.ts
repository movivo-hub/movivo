import {
  hyroxSessionContentSchema,
  runningSessionContentSchema,
  type ModalityExperience,
  type PainReport,
  type PlanPhase,
  type TrainingVenue,
} from '@movivo/shared';

import { sessionDetails } from '../session-details';

const MODALITIES = [
  {
    modality: 'RUNNING',
    level: 'INTERMEDIATE',
    venue: 'OUTDOOR',
    monthsPracticing: 30,
    weeklyKm: 28,
    recent5kSeconds: 1_450,
    wantsToStart: false,
  },
  {
    modality: 'STRENGTH',
    level: 'INTERMEDIATE',
    venue: 'FULL_GYM',
    monthsPracticing: 48,
    wantsToStart: false,
  },
  { modality: 'HYROX', level: 'BEGINNER', venue: 'HYROX_GYM', hyroxRaces: 0, wantsToStart: true },
] satisfies ModalityExperience[];

const VENUES = ['FULL_GYM', 'OUTDOOR', 'HYROX_GYM'] satisfies TrainingVenue[];

const PLAN_PHASES = [
  {
    name: 'Base aeróbia e força',
    focus: 'Volume de corrida leve, técnica de força e estabilidade do joelho direito.',
    weeks: 4,
    endsWithDeload: true,
    mesocycle: 'ADAPTATION',
  },
  {
    name: 'Construção',
    focus: 'Tiros de limiar, longão progressivo e força com mais carga.',
    weeks: 6,
    endsWithDeload: true,
    mesocycle: 'HYPERTROPHY',
  },
  {
    name: 'Específico da meia',
    focus: 'Ritmo de prova, ensaio de abastecimento e polimento nas duas últimas semanas.',
    weeks: 5,
    endsWithDeload: false,
    mesocycle: 'STRENGTH',
  },
] satisfies PlanPhase[];

const PLAN_SUMMARY =
  'Plano híbrido de 15 semanas para a meia de 11/04/2027. Segunda: intervalado de 6x800 m a 4:45-4:55/km com 90 s de trote. Sábado: longão progredindo 14, 16 e 18 km a 6:10-6:30/km. Domingo: rodagem leve de 40 min a 6:40/km. Terça e sexta: força com foco em membros inferiores e core, amplitude controlada no joelho direito. Quinta: HYROX com corrida comprometida, 4 blocos de 1 km a 5:30/km mais estação.';

const EASY_PACE = { secondsPerKm: { min: 345, max: 375 }, treadmill: false };

const SESSION_CONTENT = {
  RUN_INTERVALS: runningSessionContentSchema.parse({
    modality: 'RUNNING',
    kind: 'INTERVALS',
    workoutType: 'VO2MAX_INTERVALS',
    segments: [
      { type: 'WARMUP', durationSeconds: 900, target: { by: 'ZONE', zone: 'Z2' } },
      {
        type: 'WORK',
        repeat: 6,
        distanceMeters: 800,
        target: { by: 'PACE', secondsPerKm: { min: 260, max: 270 } },
      },
      { type: 'RECOVERY', repeat: 6, durationSeconds: 90, target: { by: 'ZONE', zone: 'Z1' } },
      { type: 'COOLDOWN', durationSeconds: 600, target: { by: 'ZONE', zone: 'Z1' } },
    ],
  }),
  HYROX_COMPROMISED: hyroxSessionContentSchema.parse({
    modality: 'HYROX',
    kind: 'COMPROMISED_RUNNING',
    rounds: 4,
    blocks: [
      {
        type: 'RUN',
        distanceMeters: 1000,
        target: { by: 'ZONE', zone: 'Z3' },
        paceReference: { secondsPerKm: { min: 300, max: 320 }, treadmill: false },
      },
      { type: 'STATION', station: 'SLED_PUSH', distanceMeters: 25, loadKg: 60 },
      { type: 'STATION', station: 'WALL_BALLS', reps: 20, loadKg: 4 },
      { type: 'REST', durationSeconds: 120 },
    ],
  }),
  RUN_LONG: runningSessionContentSchema.parse({
    modality: 'RUNNING',
    kind: 'LONG',
    segments: [
      {
        type: 'STEADY',
        distanceMeters: 16_000,
        target: { by: 'ZONE', zone: 'Z2' },
        paceReference: EASY_PACE,
      },
    ],
  }),
  RUN_EASY: runningSessionContentSchema.parse({
    modality: 'RUNNING',
    kind: 'EASY',
    segments: [
      {
        type: 'STEADY',
        durationSeconds: 2_400,
        target: { by: 'ZONE', zone: 'Z2' },
        paceReference: EASY_PACE,
      },
    ],
  }),
};

const PLAN_SESSIONS = [
  {
    key: 'RUN_INTERVALS',
    modality: 'RUNNING',
    title: 'Intervalado 6x800 m',
    priority: 'KEY',
    weeklyFrequency: 1,
    estimatedMinutes: 50,
    estimatedLoad: 400,
    kind: 'INTERVALS',
    details: sessionDetails(SESSION_CONTENT.RUN_INTERVALS),
  },
  {
    key: 'STRENGTH_A',
    modality: 'STRENGTH',
    title: 'Força A: membros inferiores',
    priority: 'IMPORTANT',
    weeklyFrequency: 1,
    estimatedMinutes: 55,
    estimatedLoad: 385,
    focus: 'Unilateral de pernas e cadeia posterior com amplitude controlada no joelho direito',
    exercises: [
      {
        name: 'Agachamento búlgaro',
        sets: 3,
        reps: '8-10',
        seconds: null,
        rir: 2,
        restSeconds: 90,
        technique: null,
      },
      {
        name: 'Levantamento terra romeno',
        sets: 3,
        reps: '8-10',
        seconds: null,
        rir: 2,
        restSeconds: 120,
        technique: null,
      },
      {
        name: 'Abdução de quadril com elástico',
        sets: 3,
        reps: '15-20',
        seconds: null,
        rir: 1,
        restSeconds: 45,
        technique: null,
      },
      {
        name: 'Prancha frontal',
        sets: 3,
        reps: null,
        seconds: 40,
        rir: null,
        restSeconds: 45,
        technique: null,
      },
    ],
  },
  {
    key: 'HYROX_COMPROMISED',
    modality: 'HYROX',
    title: 'HYROX: corrida comprometida',
    priority: 'KEY',
    weeklyFrequency: 1,
    estimatedMinutes: 70,
    estimatedLoad: 560,
    kind: 'COMPROMISED_RUNNING',
    details: sessionDetails(SESSION_CONTENT.HYROX_COMPROMISED),
  },
  {
    key: 'STRENGTH_B',
    modality: 'STRENGTH',
    title: 'Força B: corpo inteiro',
    priority: 'IMPORTANT',
    weeklyFrequency: 1,
    estimatedMinutes: 50,
    estimatedLoad: 300,
    focus: 'Empurrar, puxar e core para a postura na corrida',
    exercises: [
      {
        name: 'Supino com halteres',
        sets: 3,
        reps: '8-10',
        seconds: null,
        rir: 2,
        restSeconds: 90,
        technique: null,
      },
      {
        name: 'Remada curvada com barra',
        sets: 3,
        reps: '8-10',
        seconds: null,
        rir: 2,
        restSeconds: 90,
        technique: null,
      },
      {
        name: 'Step-up no banco',
        sets: 3,
        reps: '10-12',
        seconds: null,
        rir: 2,
        restSeconds: 60,
        technique: null,
      },
    ],
  },
  {
    key: 'RUN_LONG',
    modality: 'RUNNING',
    title: 'Longão',
    priority: 'KEY',
    weeklyFrequency: 1,
    estimatedMinutes: 100,
    estimatedLoad: 600,
    kind: 'LONG',
    details: sessionDetails(SESSION_CONTENT.RUN_LONG),
  },
  {
    key: 'RUN_EASY',
    modality: 'RUNNING',
    title: 'Rodagem leve',
    priority: 'COMPLEMENTARY',
    weeklyFrequency: 1,
    estimatedMinutes: 40,
    estimatedLoad: 160,
    kind: 'EASY',
    details: sessionDetails(SESSION_CONTENT.RUN_EASY),
  },
];

const KNEE_AFTER_INTERVALS = {
  region: 'joelho direito',
  intensity: 2,
  during: 'AFTER',
  character: 'JOINT',
  limitsMovement: false,
} satisfies PainReport;

const LAST_21_DAYS = [
  {
    performedOn: '2026-12-15',
    session: 'Força A: membros inferiores',
    modality: 'STRENGTH',
    status: 'COMPLETED',
    rpe: 7,
    durationMinutes: 55,
    load: 385,
    painReports: [],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-14',
    session: 'Intervalado 6x800 m',
    modality: 'RUNNING',
    status: 'COMPLETED',
    rpe: 8,
    durationMinutes: 50,
    load: 400,
    painReports: [KNEE_AFTER_INTERVALS],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-13',
    session: 'Rodagem leve',
    modality: 'RUNNING',
    status: 'COMPLETED',
    rpe: 4,
    durationMinutes: 42,
    load: 168,
    painReports: [],
    loggedLate: true,
  },
  {
    performedOn: '2026-12-12',
    session: 'Longão',
    modality: 'RUNNING',
    status: 'COMPLETED',
    rpe: 6,
    durationMinutes: 88,
    load: 528,
    painReports: [],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-11',
    session: 'Força B: corpo inteiro',
    modality: 'STRENGTH',
    status: 'COMPLETED',
    rpe: 7,
    durationMinutes: 48,
    load: 336,
    painReports: [],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-10',
    session: 'HYROX: corrida comprometida',
    modality: 'HYROX',
    status: 'PARTIAL',
    rpe: 9,
    durationMinutes: 52,
    load: 468,
    painReports: [],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-08',
    session: 'Força A: membros inferiores',
    modality: 'STRENGTH',
    status: 'COMPLETED',
    rpe: 7,
    durationMinutes: 55,
    load: 385,
    painReports: [],
    loggedLate: false,
  },
  {
    performedOn: '2026-12-07',
    session: 'Intervalado 6x800 m',
    modality: 'RUNNING',
    status: 'COMPLETED',
    rpe: 8,
    durationMinutes: 48,
    load: 384,
    painReports: [],
    loggedLate: false,
  },
];

const LAST_LOADS = [
  {
    exercise: 'Agachamento búlgaro',
    date: '2026-12-15',
    sets: '12 kg × 10, 12 kg × 10, 12 kg × 10',
  },
  {
    exercise: 'Levantamento terra romeno',
    date: '2026-12-15',
    sets: '40 kg × 10, 40 kg × 10, 40 kg × 8',
  },
  {
    exercise: 'Supino com halteres',
    date: '2026-12-11',
    sets: '14 kg × 10, 14 kg × 10, 14 kg × 9',
  },
  { exercise: 'Remada curvada com barra', date: '2026-12-11', sets: '30 kg × 10, 30 kg × 10' },
];

const NEXT_7_DAYS = [
  {
    scheduledOn: '2026-12-17',
    weekday: 'quinta-feira',
    slot: 'MORNING',
    status: 'PLANNED',
    modality: 'HYROX',
    session: 'HYROX: corrida comprometida',
  },
  {
    scheduledOn: '2026-12-18',
    weekday: 'sexta-feira',
    slot: 'EVENING',
    status: 'PLANNED',
    modality: 'STRENGTH',
    session: 'Força B: corpo inteiro',
  },
  {
    scheduledOn: '2026-12-19',
    weekday: 'sábado',
    slot: 'MORNING',
    status: 'PLANNED',
    modality: 'RUNNING',
    session: 'Longão',
  },
  {
    scheduledOn: '2026-12-20',
    weekday: 'domingo',
    slot: 'MORNING',
    status: 'PLANNED',
    modality: 'RUNNING',
    session: 'Rodagem leve',
  },
  {
    scheduledOn: '2026-12-21',
    weekday: 'segunda-feira',
    slot: 'MORNING',
    status: 'PLANNED',
    modality: 'RUNNING',
    session: 'Intervalado 6x800 m',
  },
  {
    scheduledOn: '2026-12-22',
    weekday: 'terça-feira',
    slot: 'EVENING',
    status: 'PLANNED',
    modality: 'STRENGTH',
    session: 'Força A: membros inferiores',
  },
];

export const REALISTIC_TRAINING = {
  modalities: MODALITIES,
  externalSports: [],
  venues: VENUES,
  activePlan: {
    planId: '8d2e4f6a-0b1c-4d3e-9f5a-7b6c5d4e3f21',
    version: 2,
    startsOn: '2026-10-26',
    summary: PLAN_SUMMARY,
    phases: PLAN_PHASES,
    currentWeek: {
      week: 8,
      weeks: 15,
      name: 'Construção',
      focus: 'Tiros de limiar, longão progressivo e força com mais carga.',
      light: false,
    },
    modalityPriorities: [
      { modality: 'RUNNING', priority: 1 },
      { modality: 'STRENGTH', priority: 2 },
      { modality: 'HYROX', priority: 3 },
    ],
    sessions: PLAN_SESSIONS,
  },
  last21Days: LAST_21_DAYS,
  lastLoads: LAST_LOADS,
  notDoneLast7Days: [],
  next7Days: NEXT_7_DAYS,
};
