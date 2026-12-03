import {
  fuelingProtocolViewSchema,
  raceViewSchema,
  type FuelingProtocolView,
  type RaceView,
} from '@movivo/shared';

export const RACE_ID = '61111111-1111-4111-8111-111111111111';
export const PROTOCOL_ID = '62222222-2222-4222-8222-222222222222';
export const FUELING_CASE_ID = '63333333-3333-4333-8333-333333333333';

export const fuelingProtocolView: FuelingProtocolView = fuelingProtocolViewSchema.parse({
  id: PROTOCOL_ID,
  version: 1,
  stage: 'INITIAL',
  status: 'PENDING_REVIEW',
  limits: {
    expectedMinutes: 125,
    bodyMassKg: 70,
    carbGPerHour: { min: 30, max: 60 },
    fluidMlPerHour: { min: 400, max: 800 },
    sodiumMgPerHour: { min: 300, max: 700 },
    carbLoading: null,
    preRaceMeal: { carbGPerKg: { min: 1, max: 2 }, hoursBefore: { min: 2, max: 3 } },
    ergogenics: [{ kind: 'CAFFEINE', unit: 'mg', dose: { min: 140, max: 210 } }],
    trialsRequired: 3,
    lastTrialDaysBefore: 10,
    conservative: false,
    sweatRateMlPerHour: null,
  },
  protocol: {
    summary: 'Gel com água a cada 20 minutos, testado antes nos longões.',
    targets: { carbGPerHour: 45, fluidMlPerHour: 500, sodiumMgPerHour: 400 },
    steps: [
      {
        phase: 'DAYS_BEFORE',
        when: 'Na véspera',
        instruction: 'Jantar com arroz ou massa, sem exagerar na fibra.',
        items: [{ name: 'Arroz', amount: '2 xícaras' }],
      },
      {
        phase: 'DURING',
        when: 'A cada 20 min',
        instruction: 'Um gel com goles de água.',
        items: [{ name: 'Gel de carboidrato', amount: '1 unidade' }],
      },
    ],
    ergogenics: [{ kind: 'CAFFEINE', dose: '200 mg', timing: '60 min antes da largada' }],
    trials: [
      {
        stage: 1,
        focus: 'TOLERANCE',
        session: 'LONG',
        carbGPerHour: 30,
        fluidMlPerHour: 400,
        sodiumMgPerHour: 300,
        ergogenic: null,
        instructions: 'Meia dose no longão de domingo.',
      },
    ],
    cautions: ['Não estrear nada no dia da prova.'],
    professionalNote: 'Conferir a tolerância à cafeína no segundo teste.',
  },
  releaseAt: '2026-12-01T22:00:00.000Z',
  clinical: false,
  exceptionCaseId: FUELING_CASE_ID,
  createdAt: '2026-11-30T22:00:00.000Z',
});

export const incompatibleRace: RaceView = raceViewSchema.parse({
  id: RACE_ID,
  status: 'ACTIVE',
  priority: 'A',
  source: 'WHATSAPP',
  details: {
    kind: 'ROAD_RUN',
    name: 'Meia Maratona do Rio',
    date: '2027-03-14',
    distanceMeters: 21_097,
    goalType: 'TIME',
    declaredTargetSeconds: 5_400,
  },
  reference: { distanceMeters: 10_000, seconds: 3_300, source: 'DECLARED' },
  assessment: {
    computedAt: '2026-11-30T22:00:00.000Z',
    weeksAvailable: 15,
    confidence: 'MEDIUM',
    basis: {
      reference: { distanceMeters: 10_000, seconds: 3_300, source: 'DECLARED' },
      weeklyKm: 15,
      longestRunKm: 8,
      runningWeeksLast8: 5,
      level: 'BEGINNER',
    },
    currentEstimateSeconds: 7_500,
    projectedRange: { fastSeconds: 7_020, slowSeconds: 7_560 },
    declaredTargetSeconds: 5_400,
    classification: 'INCOMPATIBLE',
    readiness: 'ACHIEVABLE',
    recommendedGoal: 'TIME',
    recommendedTargetSeconds: 7_200,
    volume: {
      currentWeeklyKm: 15,
      requiredPeakWeeklyKm: 35,
      reachablePeakWeeklyKm: 32,
      requiredLongRunKm: 18,
    },
    minWeeksSafe: 12,
    risks: ['VOLUME_JUMP'],
    reasons: ['A meta pede um ritmo muito mais rápido do que a marca atual sustenta.'],
    alternatives: [
      { kind: 'ADJUSTED_TIME', description: 'Mirar 2h00min nesta prova e 1h50min na próxima.' },
    ],
    gaps: [
      {
        key: 'SWEAT_RATE',
        importance: 'USEFUL',
        collectBy: 'FUELING_TRIAL',
        label: 'Taxa de suor',
      },
    ],
  },
  resultSeconds: null,
  fueling: fuelingProtocolView,
  trials: [
    {
      id: '64444444-4444-4444-8444-444444444444',
      stage: 1,
      focus: 'TOLERANCE',
      status: 'DONE',
      scheduledOn: '2026-12-06',
      plan: fuelingProtocolView.protocol.trials[0],
      feedback: {
        followedPlan: 'FULL',
        giDistress: 3,
        symptoms: ['BLOATING'],
        energyLate: 4,
        muscleCramps: false,
        weightBeforeKg: 70.4,
        weightAfterKg: 69.5,
      },
      adjustment: 'Subir o carboidrato para 45 g/h no próximo teste.',
    },
  ],
  createdAt: '2026-11-30T21:00:00.000Z',
});
