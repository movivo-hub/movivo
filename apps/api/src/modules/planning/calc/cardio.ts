export const WHO_CARDIO = {
  moderateMinutesMin: 150,
  moderateMinutesMax: 300,
  vigorousMinutesMin: 75,
  vigorousMinutesMax: 150,
  vigorousWeight: 2,
  strengthDaysMin: 2,
} as const;

const BEGINNER_WEEKLY_MINUTES = 100;
const FAT_LOSS_WEEKLY_MINUTES = 200;
const MIN_STRENGTH_MINUTES = 40;
const MAX_CARDIO_PER_SESSION = 30;
const MIN_CARDIO_PER_SESSION = 10;

export type CardioIntensity = 'MODERATE' | 'VIGOROUS';

export const CARDIO_PROFILE: Readonly<Record<string, CardioIntensity>> = {
  esteira: 'MODERATE',
  caminhada: 'MODERATE',
  eliptico: 'MODERATE',
  bicicleta_horizontal: 'MODERATE',
  ciclismo: 'MODERATE',
  simulador_de_escadas_andares: 'MODERATE',
  simulador_de_escadas_degraus: 'MODERATE',
  maquina_de_remo: 'MODERATE',
  aerobica: 'MODERATE',
  spinning: 'VIGOROUS',
  air_bike: 'VIGOROUS',
  ski_erg: 'VIGOROUS',
  corda_naval: 'VIGOROUS',
  hiit: 'VIGOROUS',
  pular_corda: 'VIGOROUS',
};

export interface CardioInput {
  goals: readonly string[];
  beginner: boolean;
  strengthSessions: number;
  minutesPerSession: number;
  runningMinutesPerWeek: number;
  externalMinutesPerWeek: number;
}

export interface CardioPrescription {
  targetMinutes: number;
  coveredMinutes: number;
  weeklyMinutes: number;
  perSession: { min: number; max: number };
  leftoverMinutes: number;
}

const FAT_LOSS_GOALS = new Set(['FAT_LOSS', 'BODY_DEFINITION']);

export function weeklyCardioTarget(input: Pick<CardioInput, 'goals' | 'beginner'>): number {
  if (input.beginner) return BEGINNER_WEEKLY_MINUTES;
  const fatLoss = input.goals.some((goal) => FAT_LOSS_GOALS.has(goal));
  return Math.min(
    WHO_CARDIO.moderateMinutesMax,
    fatLoss ? FAT_LOSS_WEEKLY_MINUTES : WHO_CARDIO.moderateMinutesMin,
  );
}

const roundTo5 = (minutes: number) => Math.round(minutes / 5) * 5;

export function cardioPrescription(input: CardioInput): CardioPrescription {
  const target = weeklyCardioTarget(input);
  const covered = Math.round(input.runningMinutesPerWeek + input.externalMinutesPerWeek);
  const missing = Math.max(0, target - covered);

  const room = Math.min(MAX_CARDIO_PER_SESSION, input.minutesPerSession - MIN_STRENGTH_MINUTES);
  const perSessionMax = room >= MIN_CARDIO_PER_SESSION ? Math.floor(room / 5) * 5 : 0;
  const capacity = input.strengthSessions * perSessionMax;

  const weeklyMinutes = missing === 0 || capacity === 0 ? 0 : roundTo5(Math.min(missing, capacity));
  return {
    targetMinutes: target,
    coveredMinutes: covered,
    weeklyMinutes,
    perSession: {
      min: weeklyMinutes > 0 ? MIN_CARDIO_PER_SESSION : 0,
      max: weeklyMinutes > 0 ? perSessionMax : 0,
    },
    leftoverMinutes: Math.max(0, missing - weeklyMinutes),
  };
}
