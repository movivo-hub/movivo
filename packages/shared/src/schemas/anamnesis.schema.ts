import { z } from 'zod';

import { subscriptionPlanIdSchema } from './subscription.schema';

import { attributionInputSchema } from '../attribution';

export const primaryGoalSchema = z.enum([
  'GAIN_MUSCLE',
  'GAIN_STRENGTH',
  'LOSE_FAT',
  'CONDITIONING',
  'HEALTH_ENERGY',
  'BUILD_ROUTINE',
  'RETURN_TO_TRAINING',
  'SPORT_EVENT',
  'OTHER',
]);
export type PrimaryGoal = z.infer<typeof primaryGoalSchema>;

export const PRIMARY_GOAL_LABELS: Readonly<Record<PrimaryGoal, string>> = {
  GAIN_MUSCLE: 'Hipertrofia',
  GAIN_STRENGTH: 'Força',
  LOSE_FAT: 'Emagrecimento',
  CONDITIONING: 'Condicionamento físico',
  HEALTH_ENERGY: 'Saúde e bem estar',
  BUILD_ROUTINE: 'Criar uma rotina de treino',
  RETURN_TO_TRAINING: 'Voltar a treinar',
  SPORT_EVENT: 'Competir em fisiculturismo',
  OTHER: 'Outro',
};

export const generationGoalSchema = primaryGoalSchema.exclude(['OTHER']);
export type GenerationGoal = z.infer<typeof generationGoalSchema>;

export function toGenerationGoal(goal: PrimaryGoal): GenerationGoal {
  return goal === 'OTHER' ? 'CONDITIONING' : goal;
}

export const emphasisRegionSchema = z.enum([
  'FULL_BODY',
  'CHEST',
  'BACK',
  'SHOULDERS',
  'BICEPS',
  'TRICEPS',
  'ABS_CORE',
  'QUADS',
  'HAMSTRINGS',
  'GLUTES',
  'CALVES',
]);
export type EmphasisRegion = z.infer<typeof emphasisRegionSchema>;

export const EMPHASIS_REGION_LABELS: Readonly<Record<EmphasisRegion, string>> = {
  FULL_BODY: 'Corpo todo, sem preferência',
  CHEST: 'Peitoral',
  BACK: 'Costas',
  SHOULDERS: 'Ombros',
  BICEPS: 'Braço',
  TRICEPS: 'Tríceps',
  ABS_CORE: 'Abdômen e core',
  QUADS: 'Quadríceps',
  HAMSTRINGS: 'Posterior de coxa',
  GLUTES: 'Glúteos',
  CALVES: 'Panturrilhas',
};

export const EMPHASIS_MUSCLE_GROUPS: Readonly<Record<EmphasisRegion, readonly string[]>> = {
  FULL_BODY: [],
  CHEST: ['peito'],
  BACK: ['costas'],
  SHOULDERS: ['ombro'],
  BICEPS: ['bíceps', 'tríceps'],
  TRICEPS: ['tríceps'],
  ABS_CORE: ['core'],
  QUADS: ['quadríceps'],
  HAMSTRINGS: ['posterior de coxa'],
  GLUTES: ['glúteo'],
  CALVES: ['panturrilha'],
};

export const trainingStatusSchema = z.enum(['NEVER', 'STOPPED', 'OCCASIONAL', 'REGULAR']);
export type TrainingStatus = z.infer<typeof trainingStatusSchema>;

export const stoppedForSchema = z.enum([
  'LT_3_MONTHS',
  'M3_TO_6',
  'M6_TO_12',
  'Y1_TO_2',
  'GT_2_YEARS',
]);
export type StoppedFor = z.infer<typeof stoppedForSchema>;

export const trainingExperienceSchema = z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']);
export type TrainingExperience = z.infer<typeof trainingExperienceSchema>;

export const pastActivitySchema = z.enum([
  'WEIGHT_TRAINING',
  'WALK_RUN',
  'CYCLING',
  'SWIMMING',
  'FOOTBALL',
  'MARTIAL_ARTS',
  'DANCE',
  'YOGA_PILATES',
  'FUNCTIONAL_CROSSFIT',
  'NONE',
  'OTHER',
]);
export type PastActivity = z.infer<typeof pastActivitySchema>;

export const consistencyBarrierSchema = z.enum([
  'LACK_OF_TIME',
  'LACK_OF_MOTIVATION',
  'DONT_KNOW_WHAT_TO_DO',
  'NO_RESULTS',
  'PAIN_OR_INJURY',
  'COST',
  'EMBARRASSMENT',
  'TIREDNESS',
  'ROUTINE_CHANGE',
  'OTHER',
]);
export type ConsistencyBarrier = z.infer<typeof consistencyBarrierSchema>;

export const sessionDurationSchema = z.enum([
  'LT_30',
  'M30_TO_45',
  'M45_TO_60',
  'M60_TO_90',
  'GT_90',
]);
export type SessionDuration = z.infer<typeof sessionDurationSchema>;

export const SESSION_DURATION_MINUTES: Readonly<Record<SessionDuration, number>> = {
  LT_30: 25,
  M30_TO_45: 30,
  M45_TO_60: 45,
  M60_TO_90: 60,
  GT_90: 90,
};

export const trainingLocationSchema = z.enum(['FULL_GYM', 'CONDO_GYM', 'HOME', 'OUTDOOR']);
export type TrainingLocation = z.infer<typeof trainingLocationSchema>;

export const TRAINING_LOCATION_LABELS: Readonly<Record<TrainingLocation, string>> = {
  FULL_GYM: 'Academia completa',
  CONDO_GYM: 'Academia de condomínio',
  HOME: 'Em casa',
  OUTDOOR: 'Ao ar livre',
};

export const preferredPeriodSchema = z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'NIGHT', 'VARIES']);
export type PreferredPeriod = z.infer<typeof preferredPeriodSchema>;

export const weekdaySchema = z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']);
export type Weekday = z.infer<typeof weekdaySchema>;

export const biologicalSexSchema = z.enum(['MALE', 'FEMALE']);
export type BiologicalSex = z.infer<typeof biologicalSexSchema>;

export const MIN_HEIGHT_CM = 100;
export const MAX_HEIGHT_CM = 250;
export const MIN_WEIGHT_KG = 30;
export const MAX_WEIGHT_KG = 300;

export const painRegionSchema = z.enum([
  'NECK',
  'SHOULDER',
  'ELBOW',
  'WRIST',
  'LOWER_BACK',
  'UPPER_BACK',
  'HIP',
  'KNEE',
  'ANKLE_FOOT',
  'OTHER',
]);
export type PainRegion = z.infer<typeof painRegionSchema>;

export const PAIN_REGION_LABELS: Readonly<Record<PainRegion, string>> = {
  NECK: 'Pescoço',
  SHOULDER: 'Ombro',
  ELBOW: 'Cotovelo',
  WRIST: 'Punho',
  LOWER_BACK: 'Lombar',
  UPPER_BACK: 'Costas (região torácica)',
  HIP: 'Quadril',
  KNEE: 'Joelho',
  ANKLE_FOOT: 'Tornozelo ou pé',
  OTHER: 'Outra',
};

export const painTrendSchema = z.enum(['IMPROVING', 'STABLE', 'WORSENING', 'UNKNOWN']);
export type PainTrend = z.infer<typeof painTrendSchema>;

export const phoneE164Schema = z
  .string()
  .regex(
    /^\+[1-9]\d{7,14}$/,
    'Telefone deve estar em formato internacional E.164 (ex.: +5511999999999).',
  );

export const PARQ_VERSION = 'parq-2026-07-v1';

export const PARQ_QUESTION_IDS = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8', 'Q9'] as const;
export type ParqQuestionId = (typeof PARQ_QUESTION_IDS)[number];

export const PARQ_QUESTION_TEXT: Readonly<Record<ParqQuestionId, string>> = {
  Q1: 'O seu médico já disse que você tem algum problema no coração ou pressão alta?',
  Q2: 'Você sente dor no peito quando faz atividade física?',
  Q3: 'No último mês, você sentiu dor no peito mesmo sem estar se exercitando?',
  Q4: 'Você já perdeu o equilíbrio por tontura ou já desmaiou?',
  Q5: 'Você toma algum medicamento contínuo para pressão ou para o coração?',
  Q6: 'Você tem algum problema em osso, articulação ou coluna que pode piorar com atividade física?',
  Q7: 'Você está grávida ou teve bebê nas últimas semanas?',
  Q8: 'Você passou por alguma cirurgia nos últimos 6 meses?',
  Q9: 'Você sabe de algum outro motivo pelo qual não deveria praticar atividade física?',
};

export const PARQ_RISK_FACTOR_LABEL: Readonly<Record<ParqQuestionId, string>> = {
  Q1: 'coração/pressão alta',
  Q2: 'dor no peito ao exercitar',
  Q3: 'dor no peito em repouso',
  Q4: 'tontura/desmaio',
  Q5: 'medicamento contínuo (pressão/coração)',
  Q6: 'osso/articulação/coluna',
  Q7: 'gravidez/pós-parto recente',
  Q8: 'cirurgia recente',
  Q9: 'outro motivo médico',
};

export const parqAnswerSchema = z.object({
  questionId: z.enum(PARQ_QUESTION_IDS),
  answer: z.boolean(),
  detail: z.string().trim().max(500).optional(),
});
export type ParqAnswer = z.infer<typeof parqAnswerSchema>;

export const parqSchema = z
  .object({
    version: z.literal(PARQ_VERSION),
    answers: z.array(parqAnswerSchema).length(9),
  })
  .superRefine((val, ctx) => {
    const ids = new Set(val.answers.map((a) => a.questionId));
    for (const id of PARQ_QUESTION_IDS) {
      if (!ids.has(id)) {
        ctx.addIssue({ code: 'custom', message: `Resposta ausente para ${id}.` });
      }
    }
    const q9 = val.answers.find((a) => a.questionId === 'Q9');
    if (q9?.answer === true && !q9.detail) {
      ctx.addIssue({ code: 'custom', message: 'Q9 marcada como "Sim" exige o motivo.' });
    }
  });
export type Parq = z.infer<typeof parqSchema>;

export const MIN_AGE_YEARS = 18;

export const UNDER_AGE_MESSAGE =
  'No momento, a Movivo está disponível apenas para maiores de 18 anos.';

export const isoDateSchema = z.iso.date({ error: 'Data inválida. Use o formato AAAA-MM-DD.' });

export function ageInYears(birthDate: string, reference: Date = new Date()): number {
  const [year, month, day] = birthDate.split('-').map(Number) as [number, number, number];
  let age = reference.getUTCFullYear() - year;
  const monthDiff = reference.getUTCMonth() + 1 - month;
  if (monthDiff < 0 || (monthDiff === 0 && reference.getUTCDate() < day)) age -= 1;
  return age;
}

export const onboardingStep1Schema = z.object({
  name: z.string().trim().min(2).max(120),
  birthDate: isoDateSchema,
  biologicalSex: biologicalSexSchema,
  heightCm: z.number().int().min(MIN_HEIGHT_CM).max(MAX_HEIGHT_CM),
  weightKg: z.number().min(MIN_WEIGHT_KG).max(MAX_WEIGHT_KG),
  phoneNumber: phoneE164Schema,
  email: z.email().max(255),
});
export type OnboardingStep1 = z.infer<typeof onboardingStep1Schema>;

const FREE_TEXT_SHORT = 120;
const FREE_TEXT_LONG = 300;

export const anamnesisFreeTextSchema = z.object({
  primaryGoalOther: z.string().trim().max(FREE_TEXT_SHORT).optional(),
  importantEventDescription: z.string().trim().max(FREE_TEXT_LONG).optional(),
  pastActivityOther: z.string().trim().max(FREE_TEXT_SHORT).optional(),
  consistencyBarrierOther: z.string().trim().max(FREE_TEXT_SHORT).optional(),
  otherSportName: z.string().trim().max(FREE_TEXT_SHORT).optional(),
  avoidedExercise: z.string().trim().max(FREE_TEXT_LONG).optional(),
});
export type AnamnesisFreeText = z.infer<typeof anamnesisFreeTextSchema>;

export const anamnesisStructuredSchema = z
  .object({
    primaryGoal: primaryGoalSchema,
    emphasis: z.array(emphasisRegionSchema).max(2).default([]),
    hasImportantEvent: z.boolean().default(false),
    importantEventDate: isoDateSchema.optional(),

    trainingStatus: trainingStatusSchema,
    stoppedFor: stoppedForSchema.optional(),
    experience: trainingExperienceSchema,
    pastActivities: z.array(pastActivitySchema).max(11).default([]),
    consistencyBarriers: z.array(consistencyBarrierSchema).max(10).default([]),

    daysPerWeek: z.number().int().min(1).max(7),
    preferredDays: z.array(weekdaySchema).max(7).default([]),
    sessionDuration: sessionDurationSchema,
    location: trainingLocationSchema,
    preferredPeriod: preferredPeriodSchema,
    practicesOtherSport: z.boolean().default(false),
    otherSportDaysPerWeek: z.number().int().min(1).max(7).optional(),

    hasAvoidedExercise: z.boolean().default(false),
  })
  .superRefine((val, ctx) => {
    if (val.emphasis.includes('FULL_BODY') && val.emphasis.length > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['emphasis'],
        message: '"Corpo todo, sem preferência" não combina com outra região de ênfase.',
      });
    }
    if (new Set(val.emphasis).size !== val.emphasis.length) {
      ctx.addIssue({ code: 'custom', path: ['emphasis'], message: 'Região de ênfase repetida.' });
    }
    if (val.pastActivities.includes('NONE') && val.pastActivities.length > 1) {
      ctx.addIssue({
        code: 'custom',
        path: ['pastActivities'],
        message: '“Nenhuma” não pode ser combinada com outra atividade.',
      });
    }
    if (val.trainingStatus === 'STOPPED' && !val.stoppedFor) {
      ctx.addIssue({
        code: 'custom',
        path: ['stoppedFor'],
        message: 'Informe há quanto tempo você está parado.',
      });
    }
    if (val.hasImportantEvent && !val.importantEventDate) {
      ctx.addIssue({
        code: 'custom',
        path: ['importantEventDate'],
        message: 'Informe a data do evento importante.',
      });
    }
    if (val.practicesOtherSport && val.otherSportDaysPerWeek === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['otherSportDaysPerWeek'],
        message: 'Informe quantos dias por semana você pratica esse esporte.',
      });
    }
  });
export type AnamnesisStructured = z.infer<typeof anamnesisStructuredSchema>;

export const anamnesisV2Schema = z
  .object({
    structured: anamnesisStructuredSchema,
    freeText: anamnesisFreeTextSchema.default({}),
  })
  .superRefine((val, ctx) => {
    const { structured: s, freeText: f } = val;
    if (s.primaryGoal === 'OTHER' && !f.primaryGoalOther) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'primaryGoalOther'],
        message: 'Conta em poucas palavras qual é seu objetivo.',
      });
    }
    if (s.hasImportantEvent && !f.importantEventDescription) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'importantEventDescription'],
        message: 'Descreva o evento importante.',
      });
    }
    if (s.pastActivities.includes('OTHER') && !f.pastActivityOther) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'pastActivityOther'],
        message: 'Informe qual outra atividade.',
      });
    }
    if (s.consistencyBarriers.includes('OTHER') && !f.consistencyBarrierOther) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'consistencyBarrierOther'],
        message: 'Informe qual outra dificuldade.',
      });
    }
    if (s.practicesOtherSport && !f.otherSportName) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'otherSportName'],
        message: 'Informe qual esporte.',
      });
    }
    if (s.hasAvoidedExercise && !f.avoidedExercise) {
      ctx.addIssue({
        code: 'custom',
        path: ['freeText', 'avoidedExercise'],
        message: 'Informe qual exercício você prefere não fazer.',
      });
    }
  });
export type AnamnesisV2 = z.infer<typeof anamnesisV2Schema>;

export const painPointSchema = z.object({
  region: painRegionSchema,
  intensity: z.number().int().min(0).max(10),
  regionOther: z.string().trim().max(100).optional(),
});
export type PainPoint = z.infer<typeof painPointSchema>;

export const painAssessmentSchema = z
  .object({
    hasPain: z.boolean(),
    points: z.array(painPointSchema).max(10).default([]),
    trend: painTrendSchema.optional(),
    trigger: z.string().trim().max(FREE_TEXT_LONG).optional(),
    hasProfessionalExplanation: z.boolean().default(false),
    professionalExplanation: z.string().trim().max(500).optional(),
    underMedicalFollowUp: z.boolean().default(false),
    hasAvoidanceRecommendation: z.boolean().default(false),
    avoidanceRecommendation: z.string().trim().max(500).optional(),
  })
  .superRefine((val, ctx) => {
    if (!val.hasPain) {
      if (val.points.length > 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['points'],
          message: 'Sem dor informada, não se coletam regiões de dor.',
        });
      }
      return;
    }
    if (val.points.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['points'], message: 'Informe ao menos uma região.' });
    }
    if (new Set(val.points.map((p) => p.region)).size !== val.points.length) {
      ctx.addIssue({ code: 'custom', path: ['points'], message: 'Região de dor repetida.' });
    }
    if (val.points.some((p) => p.region === 'OTHER' && !p.regionOther)) {
      ctx.addIssue({ code: 'custom', path: ['points'], message: 'Informe qual outra região.' });
    }
    if (!val.trend) {
      ctx.addIssue({ code: 'custom', path: ['trend'], message: 'Informe a tendência da dor.' });
    }
    if (val.hasProfessionalExplanation && !val.professionalExplanation) {
      ctx.addIssue({
        code: 'custom',
        path: ['professionalExplanation'],
        message: 'Conte o que o profissional te explicou.',
      });
    }
    if (val.hasAvoidanceRecommendation && !val.avoidanceRecommendation) {
      ctx.addIssue({
        code: 'custom',
        path: ['avoidanceRecommendation'],
        message: 'Informe o que foi recomendado evitar.',
      });
    }
  });
export type PainAssessment = z.infer<typeof painAssessmentSchema>;

export const onboardingStep2Schema = z.object({
  anamnesis: anamnesisV2Schema,
  pain: painAssessmentSchema,
});
export type OnboardingStep2 = z.infer<typeof onboardingStep2Schema>;

export const PARQ_DECLARATIONS_VERSION = 'parq-declaracoes-2026-08-v1';

export const PARQ_DECLARATIONS: readonly { id: string; label: string }[] = [
  {
    id: 'TRUTHFUL',
    label: 'Declaro que as informações que forneci são verdadeiras e estão atualizadas nesta data.',
  },
  {
    id: 'WILL_REPORT_CHANGES',
    label:
      'Estou ciente de que devo comunicar à MOVIVO qualquer mudança na minha condição de saúde.',
  },
  {
    id: 'MAY_REQUIRE_REVIEW',
    label:
      'Estou ciente de que uma resposta positiva neste questionário pode exigir a análise do profissional de Educação Física responsável antes de o meu treino ser preparado.',
  },
] as const;

const DECLARATION_IDS = PARQ_DECLARATIONS.map((d) => d.id) as [string, ...string[]];

export const onboardingStep3Schema = z
  .object({
    parq: parqSchema,
    declarationsVersion: z.literal(PARQ_DECLARATIONS_VERSION),
    declarations: z.array(z.enum(DECLARATION_IDS)).length(PARQ_DECLARATIONS.length),
  })
  .superRefine((val, ctx) => {
    const accepted = new Set(val.declarations);
    for (const declaration of PARQ_DECLARATIONS) {
      if (!accepted.has(declaration.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['declarations'],
          message: `Declaração obrigatória ausente: ${declaration.id}.`,
        });
      }
    }
  });
export type OnboardingStep3 = z.infer<typeof onboardingStep3Schema>;

export const PHONE_CODE_LENGTH = 6;

export const sendPhoneCodeSchema = z.object({ phoneNumber: phoneE164Schema });
export type SendPhoneCodeInput = z.infer<typeof sendPhoneCodeSchema>;

export const verifyPhoneCodeSchema = z.object({
  code: z.string().regex(/^\d{6}$/, 'O código tem 6 dígitos.'),
});
export type VerifyPhoneCodeInput = z.infer<typeof verifyPhoneCodeSchema>;

export const startAnamnesisSchema = z.object({
  planId: subscriptionPlanIdSchema.default('MONTHLY'),
  primaryGoal: primaryGoalSchema.optional(),
  attribution: attributionInputSchema.optional(),
});
export type StartAnamnesisInput = z.infer<typeof startAnamnesisSchema>;

export const onboardingOutcomeSchema = z.enum(['READY', 'PENDING_REVIEW']);
export type OnboardingOutcome = z.infer<typeof onboardingOutcomeSchema>;
