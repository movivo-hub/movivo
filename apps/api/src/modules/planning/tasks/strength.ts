import { z } from 'zod';

import { mesocycleSchema } from '@movivo/shared';

import {
  advisoryValidator,
  defineAgentTask,
  type Validator,
  type Violation,
} from '../../../core/agents/agent-task';
import { deviation, excess } from '../calc/methodology-guard';
import { strengthRules } from '../calc/params';
import {
  blockOutputSchema,
  combinedSlotSchema,
  combinedSlotViolations,
  COMBINED_SLOT_RULE,
  totalFrequency,
  type BlockOutput,
} from './blocks';
import {
  internalLanguageViolations,
  outputLanguageViolations,
  weekdayMentionViolations,
  BODY_COMPOSITION_RULE,
  PROFESSIONAL_INSTRUCTION_RULE,
  STUDENT_TEXT_RULE,
  professionalInstructionSchema,
} from './common';

export const strengthCandidateSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  pattern: z.string().min(1).max(30),
  muscleGroups: z.array(z.string().min(1).max(40)).min(1).max(6),
  equipment: z.array(z.string().max(40)).max(4),
  measurement: z.enum(['REPS', 'DURATION']),
  caution: z.string().min(1).max(200).optional(),
});
export type StrengthCandidate = z.infer<typeof strengthCandidateSchema>;

export const cardioCandidateSchema = z.object({
  id: z.string().min(1).max(80),
  name: z.string().min(1).max(120),
  intensity: z.enum(['MODERATE', 'VIGOROUS']),
});
export type CardioCandidate = z.infer<typeof cardioCandidateSchema>;

export const strengthCardioSchema = z.object({
  targetMinutes: z.number().int().min(0).max(300),
  coveredMinutes: z.number().int().min(0).max(1_000),
  weeklyMinutes: z.number().int().min(5).max(300),
  perSessionMinutes: z.object({
    min: z.number().int().min(5).max(30),
    max: z.number().int().min(5).max(30),
  }),
  leftoverMinutes: z.number().int().min(0).max(300),
  candidates: z.array(cardioCandidateSchema).min(1).max(12),
});

export const strengthInputSchema = z.object({
  level: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
  goal: z.enum(['HYPERTROPHY', 'STRENGTH', 'MUSCULAR_ENDURANCE']),
  phase: mesocycleSchema,
  sessionsPerWeek: z.number().int().min(1).max(6),
  minutesPerSession: z.number().int().min(20).max(180),
  weeksInBlock: z.number().int().min(1).max(12),
  split: z.enum(['FULL_BODY', 'UPPER_LOWER', 'PUSH_PULL_LEGS', 'BODY_PART', 'NO_PREFERENCE']),
  modalityPriority: z.number().int().min(1).max(3),
  candidates: z.array(strengthCandidateSchema).min(8).max(160),
  preferredExerciseIds: z.array(z.string()).max(40),
  emphasisMuscleGroups: z.array(z.string().max(40)).max(6).optional(),
  timeBudget: z
    .object({
      maxSetsPerSession: z.number().int().min(1).max(60),
      restSeconds: z.object({
        compound: z.number().int().min(0).max(600),
        isolation: z.number().int().min(0).max(600),
      }),
      weeklySetsTarget: z.number().int().min(0).max(40),
      weeklySetsThatFit: z.number().int().min(1).max(60),
    })
    .optional(),
  cardio: strengthCardioSchema.optional(),
  dailyActivityMinutes: z.number().int().min(5).max(300).optional(),
  combined: combinedSlotSchema.optional(),
  professionalInstruction: professionalInstructionSchema,
});
export type StrengthInput = z.infer<typeof strengthInputSchema>;

const MAJOR_GROUPS = ['peito', 'costas', 'ombro', 'quadríceps', 'posterior de coxa', 'glúteo'];
const MIN_OPTIONS_TO_REQUIRE = 3;
const WARMUP_MINUTES = 5;
const SECONDS_UNDER_TENSION_PER_SET = 45;

type RestKind = 'COMPOUND' | 'ISOLATION' | 'CORE';

function restKindOf(candidate: StrengthCandidate | undefined): RestKind {
  if (candidate?.pattern === 'ISOLATION') return 'ISOLATION';
  if (candidate?.pattern === 'CORE') return 'CORE';
  return 'COMPOUND';
}

const REST_KIND_LABEL: Record<RestKind, string> = {
  COMPOUND: 'multiarticular',
  ISOLATION: 'isolado',
  CORE: 'core',
};

function restRangeFor(
  rules: ReturnType<typeof strengthRules>,
  kind: RestKind,
): { min: number; max: number; label: string } | null {
  const own = rules.restByKind[kind];
  const range = own ?? (kind === 'CORE' ? rules.restByKind['ISOLATION'] : undefined);
  if (!range) return null;
  const label = kind === 'CORE' && !own ? 'core (descansa como isolado)' : REST_KIND_LABEL[kind];
  return {
    min: range.min,
    max: Math.max(range.max, rules.restByKind['STRENGTH_MAIN']?.max ?? range.max),
    label,
  };
}

function cardioIdsOf(input: StrengthInput): Set<string> {
  return new Set(input.cardio?.candidates.map((c) => c.id));
}

const MAX_VIGOROUS_SHARE = 0.5;
const CARDIO_WEEK_TOLERANCE_LOW = 0.7;
const CARDIO_WEEK_TOLERANCE_HIGH = 1.25;

const cardioMinutes = (e: { sets: number; durationSeconds?: number }) =>
  (e.sets * (e.durationSeconds ?? 0)) / 60;

const DEFAULT_REST_MIN = { compound: 90, isolation: 60 };

export interface StrengthTimeBudget {
  maxSetsPerSession: number;
  restSeconds: { compound: number; isolation: number };
  weeklySetsTarget: number;
  weeklySetsThatFit: number;
}

type StrengthRules = ReturnType<typeof strengthRules>;

function minimumRest(rules: StrengthRules) {
  return {
    compound: rules.restByKind['COMPOUND']?.min ?? DEFAULT_REST_MIN.compound,
    isolation: rules.restByKind['ISOLATION']?.min ?? DEFAULT_REST_MIN.isolation,
  };
}

export function setsThatFitInSession(
  minutesPerSession: number,
  rules: StrengthRules,
  cardioMinutes = 0,
): number {
  const rest = minimumRest(rules);
  const perSet = SECONDS_UNDER_TENSION_PER_SET + (rest.compound * 2 + rest.isolation) / 3;
  return Math.max(
    4,
    Math.floor(((minutesPerSession - WARMUP_MINUTES - cardioMinutes) * 60) / perSet),
  );
}

function viableGroupOf(candidates: readonly StrengthCandidate[]): (group: string) => boolean {
  const optionsPerGroup = new Map<string, number>();
  for (const c of candidates) {
    const group = c.muscleGroups[0];
    if (group) optionsPerGroup.set(group, (optionsPerGroup.get(group) ?? 0) + 1);
  }
  return (group) => (optionsPerGroup.get(group) ?? 0) >= MIN_OPTIONS_TO_REQUIRE;
}

function majorGroupsWithOptions(candidates: readonly StrengthCandidate[]): string[] {
  return MAJOR_GROUPS.filter(viableGroupOf(candidates));
}

export interface StrengthVolumeFit {
  setsPerSession: number;
  weeklySetsTarget: number;
  sessionsToReachTarget: number;
}

export function strengthVolumeFit(
  minutesPerSession: number,
  rules: StrengthRules,
): StrengthVolumeFit {
  const setsPerSession = setsThatFitInSession(minutesPerSession, rules);
  const weeklySetsTarget = rules.weeklySetsPerMuscle?.min ?? 0;
  return {
    setsPerSession,
    weeklySetsTarget,
    sessionsToReachTarget: Math.max(
      1,
      Math.ceil((weeklySetsTarget * MAJOR_GROUPS.length) / setsPerSession),
    ),
  };
}

export function strengthTimeBudget(
  input: Pick<StrengthInput, 'minutesPerSession' | 'sessionsPerWeek' | 'candidates' | 'cardio'>,
  rules: StrengthRules,
): StrengthTimeBudget {
  const maxSetsPerSession = setsThatFitInSession(
    input.minutesPerSession,
    rules,
    input.cardio?.perSessionMinutes.max ?? 0,
  );
  const required = majorGroupsWithOptions(input.candidates).length;
  const weeklySetsTarget = rules.weeklySetsPerMuscle?.min ?? 0;
  const fits =
    required > 0
      ? Math.floor((maxSetsPerSession * input.sessionsPerWeek) / required)
      : weeklySetsTarget;
  return {
    maxSetsPerSession,
    restSeconds: minimumRest(rules),
    weeklySetsTarget,
    weeklySetsThatFit: Math.max(1, fits),
  };
}

export const strengthValidators: Validator<StrengthInput, BlockOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    output.sessions.forEach((s, index) => {
      if (s.content.modality !== 'STRENGTH') {
        violations.push({
          path: `sessions.${index}.content.modality`,
          message: 'este bloco só contém sessões de musculação',
        });
      }
    });
    if (totalFrequency(output.sessions) !== input.sessionsPerWeek) {
      violations.push({
        path: 'sessions',
        message: `a soma das frequências semanais deve ser ${input.sessionsPerWeek} (veio ${totalFrequency(output.sessions)})`,
      });
    }
    return [...violations, ...combinedSlotViolations(input.combined, output.sessions)];
  },

  (input, output, context) => {
    const violations: Violation[] = [];
    const byId = new Map(input.candidates.map((c) => [c.id, c]));
    const cardioIds = cardioIdsOf(input);
    const rules = strengthRules(context.methodology.STRENGTH, input.level);
    output.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      const seen = new Set<string>();
      session.content.exercises.forEach((exercise, ei) => {
        const path = `sessions.${si}.content.exercises.${ei}`;
        if (cardioIds.has(exercise.exerciseId)) {
          if (exercise.reps || !exercise.durationSeconds) {
            violations.push({
              path: `${path}.durationSeconds`,
              message: 'cardio é prescrito por tempo (durationSeconds), nunca por repetições',
            });
          }
          if (seen.has(exercise.exerciseId)) {
            violations.push({
              path: `${path}.exerciseId`,
              message: 'exercício repetido na sessão',
            });
          }
          seen.add(exercise.exerciseId);
          return;
        }
        const candidate = byId.get(exercise.exerciseId);
        if (!candidate) {
          violations.push({
            path: `${path}.exerciseId`,
            message: `"${exercise.exerciseId}" não está entre os exercícios permitidos`,
          });
        } else if (candidate.measurement === 'DURATION' && exercise.reps) {
          violations.push({ path: `${path}.reps`, message: 'este exercício é por tempo' });
        } else if (candidate.measurement === 'REPS' && exercise.durationSeconds) {
          violations.push({
            path: `${path}.durationSeconds`,
            message: 'este exercício é por repetições',
          });
        }
        if (seen.has(exercise.exerciseId)) {
          violations.push({ path: `${path}.exerciseId`, message: 'exercício repetido na sessão' });
        }
        seen.add(exercise.exerciseId);
      });
      const resistanceCount = session.content.exercises.filter(
        (e) => !cardioIds.has(e.exerciseId),
      ).length;
      if (rules.maxExercisesPerSession !== null && resistanceCount > rules.maxExercisesPerSession) {
        violations.push(
          deviation(
            `sessions.${si}.content.exercises`,
            `${resistanceCount} exercícios na sessão; a metodologia indica no máximo ${rules.maxExercisesPerSession}`,
          ),
        );
      }
    });
    return violations;
  },

  (input, output, context) => {
    const rules = strengthRules(context.methodology.STRENGTH, input.level);
    const byId = new Map(input.candidates.map((c) => [c.id, c]));
    const weekly = new Map<string, number>();
    const frequency = new Map<string, number>();
    const violations: Violation[] = [];
    output.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      const perSession = new Map<string, number>();
      for (const exercise of session.content.exercises) {
        const primary = byId.get(exercise.exerciseId)?.muscleGroups[0];
        if (!primary) continue;
        perSession.set(primary, (perSession.get(primary) ?? 0) + exercise.sets);
      }
      for (const [group, sets] of perSession) {
        weekly.set(group, (weekly.get(group) ?? 0) + sets * session.weeklyFrequency);
        frequency.set(group, (frequency.get(group) ?? 0) + session.weeklyFrequency);
        if (rules.maxSetsPerMusclePerSession !== null && sets > rules.maxSetsPerMusclePerSession) {
          violations.push(
            excess(
              `sessions.${si}`,
              `${sets} séries de ${group} numa sessão (máximo ${rules.maxSetsPerMusclePerSession})`,
              sets,
              rules.maxSetsPerMusclePerSession,
            ),
          );
        }
      }
    });
    const required = majorGroupsWithOptions(input.candidates);
    const summary = `Volume atual por grupo (séries/semana): ${[...weekly.entries()].map(([g, n]) => `${g} ${n}`).join(', ') || 'nenhum'}.`;
    const range = rules.weeklySetsPerMuscle;
    if (range) {
      for (const [group, sets] of weekly) {
        if (sets > range.max) {
          violations.push(
            excess(
              'sessions',
              `${sets} séries/semana de ${group} (máximo ${range.max} para o nível). ${summary}`,
              sets,
              range.max,
            ),
          );
        }
      }
      const below = required.filter((group) => (weekly.get(group) ?? 0) < range.min);
      if (below.length > 0) {
        const budget = strengthTimeBudget(input, rules);
        const cause =
          budget.weeklySetsThatFit < range.min
            ? ` Com ${input.sessionsPerWeek} sessão(ões) de ${input.minutesPerSession} min cabem cerca de ${budget.weeklySetsThatFit} séries por grupo na semana: o tempo não comporta o mínimo; mais sessões de musculação resolveriam.`
            : '';
        violations.push(
          deviation(
            'sessions',
            `abaixo do volume mínimo da metodologia (${range.min} séries/semana por grupo): ${below.map((group) => `${group} ${weekly.get(group) ?? 0}`).join(', ')}.${cause}`,
          ),
        );
      }
    }
    if (
      rules.minFrequencyPerMuscle !== null &&
      input.sessionsPerWeek >= rules.minFrequencyPerMuscle
    ) {
      for (const group of required) {
        if ((frequency.get(group) ?? 0) < rules.minFrequencyPerMuscle) {
          violations.push(
            deviation(
              'sessions',
              `${group} treinado ${frequency.get(group) ?? 0}×/semana; a metodologia indica ao menos ${rules.minFrequencyPerMuscle}×`,
            ),
          );
        }
      }
    }
    return violations;
  },

  (input, output, context) => {
    const emphasis = input.emphasisMuscleGroups ?? [];
    if (emphasis.length === 0 || input.sessionsPerWeek < 2) return [];
    const rules = strengthRules(context.methodology.STRENGTH, input.level);
    const byId = new Map(input.candidates.map((c) => [c.id, c]));
    const weekly = new Map<string, number>();
    for (const session of output.sessions) {
      if (session.content.modality !== 'STRENGTH') continue;
      for (const exercise of session.content.exercises) {
        const primary = byId.get(exercise.exerciseId)?.muscleGroups[0];
        if (primary) {
          weekly.set(primary, (weekly.get(primary) ?? 0) + exercise.sets * session.weeklyFrequency);
        }
      }
    }
    const viable = viableGroupOf(input.candidates);
    const others = MAJOR_GROUPS.filter((group) => !emphasis.includes(group) && viable(group));
    if (others.length === 0) return [];
    const average =
      others.reduce((sum, group) => sum + (weekly.get(group) ?? 0), 0) / others.length;
    const ceiling = rules.weeklySetsPerMuscle?.max ?? Number.POSITIVE_INFINITY;
    const target = Math.min(Math.ceil(average), ceiling);
    const violations: Violation[] = [];
    for (const group of emphasis.filter(viable)) {
      const sets = weekly.get(group) ?? 0;
      if (sets < target) {
        violations.push({
          path: 'sessions',
          message: `${group} é ênfase pedida pelo aluno e tem ${sets} séries/semana, abaixo da média dos demais grupos principais (${target}). Dê mais volume e frequência a ${group}.`,
        });
      }
    }
    return violations;
  },

  advisoryValidator((input, output, context) => {
    const rules = strengthRules(context.methodology.STRENGTH, input.level);
    const byId = new Map(input.candidates.map((c) => [c.id, c]));
    const cardioIds = cardioIdsOf(input);
    const violations: Violation[] = [];
    const rir = rules.rirByPhase[input.phase];
    const reps = rules.repsByGoal[input.goal];
    const enduranceMax = rules.repsByGoal['MUSCULAR_ENDURANCE']?.max ?? reps?.max;
    output.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      session.content.exercises.forEach((exercise, ei) => {
        if (cardioIds.has(exercise.exerciseId)) return;
        const path = `sessions.${si}.content.exercises.${ei}`;
        if (
          rir &&
          exercise.rir !== undefined &&
          (exercise.rir < rir.min || exercise.rir > rir.max)
        ) {
          violations.push({
            path: `${path}.rir`,
            message: `RIR ${exercise.rir} fora da faixa da fase ${input.phase} (${rir.min}–${rir.max})`,
          });
        }
        if (exercise.reps && reps && enduranceMax !== undefined) {
          if (
            exercise.reps.min < reps.min ||
            exercise.reps.max > Math.max(reps.max, enduranceMax)
          ) {
            violations.push({
              path: `${path}.reps`,
              message: `repetições ${exercise.reps.min}–${exercise.reps.max} fora da faixa do objetivo (${reps.min}–${Math.max(reps.max, enduranceMax)})`,
            });
          }
        }
        const candidate = byId.get(exercise.exerciseId);
        const rest = restRangeFor(rules, restKindOf(candidate));
        if (rest && (exercise.restSeconds < rest.min || exercise.restSeconds > rest.max)) {
          const name = candidate?.name ?? exercise.exerciseId;
          violations.push({
            path: `${path}.restSeconds`,
            message: `descanso de ${exercise.restSeconds}s em "${name}" fora da faixa de ${rest.label} (${rest.min}–${rest.max}s)`,
          });
        }
      });
    });
    return violations;
  }),

  (input, output, context) => {
    const violations: Violation[] = [];
    const budget = strengthTimeBudget(
      input,
      strengthRules(context.methodology.STRENGTH, input.level),
    );
    output.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      const seconds = session.content.exercises.reduce(
        (sum, e) =>
          sum + e.sets * ((e.durationSeconds ?? SECONDS_UNDER_TENSION_PER_SET) + e.restSeconds),
        0,
      );
      const minutes = WARMUP_MINUTES + seconds / 60;
      if (session.estimatedMinutes > input.minutesPerSession) {
        violations.push({
          path: `sessions.${si}.estimatedMinutes`,
          message: `${session.estimatedMinutes} min passa do tempo disponível (${input.minutesPerSession} min)`,
        });
      }
      if (minutes > input.minutesPerSession * 1.1) {
        const cardioIds = cardioIdsOf(input);
        const resistance = session.content.exercises.filter((e) => !cardioIds.has(e.exerciseId));
        const sets = resistance.reduce((sum, e) => sum + e.sets, 0);
        const { compound, isolation } = budget.restSeconds;
        violations.push({
          path: `sessions.${si}.content.exercises`,
          message: `séries, descansos e cardio somam ~${Math.round(minutes)} min; o aluno tem ${input.minutesPerSession} min. Antes de cortar séries, use o descanso mínimo da metodologia (${compound} s nos multiarticulares, ${isolation} s nos isolados e no core): assim cabem até ${budget.maxSetsPerSession} séries de musculação nesta sessão (hoje ${sets}). Se ainda assim não couber, corte das sessões e grupos com mais séries, mantendo o volume distribuído entre os grupos principais.`,
        });
      }
      if (session.estimatedMinutes < minutes * 0.7) {
        violations.push({
          path: `sessions.${si}.estimatedMinutes`,
          message: `estimativa de ${session.estimatedMinutes} min não bate com o conteúdo (~${Math.round(minutes)} min)`,
        });
      }
    });
    return violations;
  },

  (input, output) => {
    const cardio = input.cardio;
    if (!cardio) return [];
    const ids = cardioIdsOf(input);
    const intensity = new Map(cardio.candidates.map((c) => [c.id, c.intensity]));
    const violations: Violation[] = [];
    let weekly = 0;
    let vigorous = 0;
    let sessionsWithCardio = 0;
    output.sessions.forEach((session, si) => {
      if (session.content.modality !== 'STRENGTH') return;
      const exercises = session.content.exercises;
      const first = exercises.findIndex((e) => ids.has(e.exerciseId));
      if (first < 0) return;
      sessionsWithCardio += session.weeklyFrequency;
      if (exercises.slice(first).some((e) => !ids.has(e.exerciseId))) {
        violations.push({
          path: `sessions.${si}.content.exercises`,
          message: 'o cardio vai no fim da sessão, depois da musculação',
        });
      }
      const minutes = exercises
        .filter((e) => ids.has(e.exerciseId))
        .reduce((sum, e) => sum + cardioMinutes(e), 0);
      if (
        minutes > cardio.perSessionMinutes.max + 1 ||
        minutes < cardio.perSessionMinutes.min - 1
      ) {
        violations.push(
          deviation(
            `sessions.${si}.content.exercises`,
            `cardio de ${Math.round(minutes)} min na sessão; a faixa é ${cardio.perSessionMinutes.min}–${cardio.perSessionMinutes.max} min`,
          ),
        );
      }
      for (const e of exercises) {
        if (!ids.has(e.exerciseId)) continue;
        const m = cardioMinutes(e) * session.weeklyFrequency;
        weekly += m;
        if (intensity.get(e.exerciseId) === 'VIGOROUS') vigorous += m;
      }
    });
    const low = Math.floor(cardio.weeklyMinutes * CARDIO_WEEK_TOLERANCE_LOW);
    const high = Math.ceil(cardio.weeklyMinutes * CARDIO_WEEK_TOLERANCE_HIGH);
    if (weekly < low || weekly > high) {
      violations.push(
        deviation(
          'sessions',
          `${Math.round(weekly)} min de cardio na semana; a meta para as sessões é ${cardio.weeklyMinutes} min (aceita ${low}–${high})`,
        ),
      );
    }
    const needed = Math.min(
      input.sessionsPerWeek,
      Math.ceil(cardio.weeklyMinutes / cardio.perSessionMinutes.max),
    );
    if (sessionsWithCardio < needed) {
      violations.push(
        deviation(
          'sessions',
          `cardio em ${sessionsWithCardio} sessão(ões) por semana; a meta indica pelo menos ${needed}`,
        ),
      );
    }
    if (weekly > 0 && vigorous / weekly > MAX_VIGOROUS_SHARE) {
      violations.push(
        deviation(
          'sessions',
          'mais da metade do cardio da semana é vigoroso (HIIT, tiros); a orientação é no máximo metade',
        ),
      );
    }
    return violations;
  },

  (_input, output) =>
    weekdayMentionViolations([
      { path: 'summary', text: output.summary },
      ...output.notes.map((text, i) => ({ path: `notes.${i}`, text })),
    ]),

  (_input, output) => outputLanguageViolations(output),

  (_input, output) => internalLanguageViolations(output),
];

export const strengthTask = defineAgentTask<StrengthInput, BlockOutput>({
  id: 'strength.build_block',
  role: 'Treinador de musculação da MOVIVO. Você monta blocos de treino de força seguros, progressivos e que cabem na rotina real do aluno, partindo da metodologia publicada pelos profissionais de Educação Física e otimizando pelo que a ciência indica para o objetivo dele.',
  instructions: `Monte o bloco de musculação do aluno.

Regras de montagem:
1. Use SOMENTE exercícios da lista "candidates" (exerciseId exato). Eles já respeitam local, nível e limitações do aluno; prefira os de "preferredExerciseIds" quando forem equivalentes.
2. A soma de weeklyFrequency das sessões deve ser exatamente "sessionsPerWeek". Respeite a divisão ("split"); com NO_PREFERENCE, escolha a que melhor distribui o volume e a recuperação entre os dias.
3. Volume, frequência por grupo, esforço (RIR da fase), repetições do objetivo e descanso partem das faixas da metodologia: são o norte, não uma trava. Saia delas quando a ciência e o caso do aluno pedirem, sem passar do que é seguro. O grupo muscular de uma série é o primeiro da lista "muscleGroups". Todo grupo principal com opções em "candidates" (peito, costas, ombro, quadríceps, posterior de coxa, glúteo) precisa de volume direto e, sempre que possível, da frequência mínima por grupo. Quando o tempo não comporta o piso semanal em todos, distribua o que cabe por igual entre os grupos principais e só depois dê volume extra (inclusive à ênfase); nunca zere um grupo principal para caber no tempo. A equipe é avisada quando o volume fica abaixo do mínimo.
4. Cada sessão tem de caber em "minutesPerSession": séries × (execução + descanso) + aquecimento. Estime estimatedMinutes honestamente; estimatedRpe (CR-10) coerente com o esforço.
5. Ordem: multiarticulares primeiro, isolados depois. O tipo de cada exercício para o descanso vem do "pattern" do candidato: ISOLATION e CORE (abdominal, prancha, lombar) descansam na faixa de isolado; todos os outros padrões, na de multiarticular.Ofereça progressão clara em "notes" (como e quando subir carga) em linguagem simples. Limites de texto: no máximo 5 notas do bloco, cada uma com até 250 caracteres e uma ideia só; "notes" de cada exercício com até 300 caracteres.
6. priority: marque como KEY as sessões que não podem faltar na semana (as de maior volume do foco principal). Exercício por tempo usa durationSeconds, nunca reps.
7. Se "emphasisMuscleGroups" vier preenchida, é a ênfase que o ALUNO escolheu e ela vem SEMPRE em primeiro lugar: dê a esses grupos mais volume e frequência (ao menos a média dos demais grupos principais), sempre DENTRO das faixas da metodologia e sem sacrificar os demais grupos principais. Os grupos "TO_DEVELOP" da avaliação por foto ("bodyComposition") vêm depois: complementam a ênfase sem tirar volume dela; se o aluno não escolheu ênfase (corpo todo), eles passam a orientar onde dar mais volume.
8. "phase" é o mesociclo deste bloco e "weeksInBlock" a duração dele, ambos já decididos: prescreva repetições, RIR, séries e descanso pelas faixas da metodologia para essa fase (Adaptação: prioridade à execução e menor volume; Força: menos séries e mais descanso nos multiarticulares-chave; Recuperação: volume reduzido mantendo frequência e exercícios). phases: UMA fase, com o foco do bloco em uma frase e endsWithDeload quando a metodologia ou a orientação pedirem recuperação no fim; o nome e as semanas são fixados pelo sistema. summary: 2 a 3 frases claras para o aluno, sem prometer resultado e sem citar dias da semana (a agenda é calculada pelo sistema).
9. ${BODY_COMPOSITION_RULE}
10. ${PROFESSIONAL_INSTRUCTION_RULE}
11. CARDIO (OMS). Quando "cardio" vier preenchido, a musculação carrega parte da atividade aeróbia da semana (a OMS recomenda 150 a 300 min de atividade moderada por semana, ou 75 a 150 de vigorosa, e musculação em 2 ou mais dias): distribua "cardio.weeklyMinutes" entre as sessões de musculação, de "perSessionMinutes.min" a "perSessionMinutes.max" por sessão, SEMPRE no fim da sessão, depois da força. Use SOMENTE os exercícios de "cardio.candidates" (exerciseId exato), por tempo (durationSeconds, sets 1, restSeconds 0, loadStrategy BODYWEIGHT, sem reps nem rir). Varie o equipamento entre as sessões (esteira, elíptico, bicicleta, simulador de escadas…); intensidade MODERATE em ritmo de conversa (PSE 5–6) e, no máximo, metade do tempo em VIGOROUS (HIIT/tiros, PSE 7–8) apenas quando houver exercício vigoroso na lista. Descreva o ritmo em "notes" do exercício. O tempo do cardio já está reservado dentro de "minutesPerSession" (a parte da força fica com o resto): não tire volume da força além do que o tempo da força exige. Se "cardio.leftoverMinutes" > 0, diga em "notes" do bloco que o restante da meta se completa com caminhadas leves no dia a dia. Sem "cardio", não inclua cardio. Se vier "dailyActivityMinutes", a sessão é curta demais para cardio sem tirar volume da força: não inclua cardio e diga em "notes" do bloco, em uma nota curta, que a meta de atividade aeróbia da semana (cerca de esse tempo) se completa com caminhadas e atividade no dia a dia.
12. TEMPO: "timeBudget" vem calculado pelo sistema. Planeje cada sessão com no máximo "timeBudget.maxSetsPerSession" séries de musculação. A meta de cada grupo principal é "timeBudget.weeklySetsTarget" séries na semana (o mínimo da metodologia); "timeBudget.weeklySetsThatFit" é quanto cabe por grupo no tempo da semana. Quando o tempo é curto, use os descansos de "timeBudget.restSeconds" (multiarticulares e isolados) antes de cortar séries, e prefira séries efetivas a exercícios a mais. Confira antes de responder: cada grupo principal (peito, costas, ombro, quadríceps, posterior de coxa, glúteo) aparece em pelo menos 2 sessões da semana (com 2 sessões, nas duas) e soma o mínimo semanal; não concentre volume em peito, costas ou quadríceps deixando glúteo ou posterior abaixo do mínimo.
13. ${STUDENT_TEXT_RULE} Vale para summary, fases, sessões, notas dos exercícios e notas do bloco.
14. ${COMBINED_SLOT_RULE} Nas sessões combinadas, a musculação vem primeiro.
15. DOR: dor não tira exercício nem grupo muscular do plano; exercício bem dosado faz parte da recuperação (amplitude, carga, ritmo e volume é que se ajustam). Candidato com "caution" é de uma região com dor do aluno: use-o com a dose de "caution" escrita em "notes" do exercício e prefira variações que o aluno tolera (amplitude parcial, isometria, apoio, máquina), progredindo pela tolerância. Os exercícios que o aluno disse que pioram a dor já saíram da lista; não os traga de volta neste bloco. Quando a dor baixou no acompanhamento, eles voltam à lista com "volta aos poucos" na "caution": use no máximo um deles por sessão, com essa dose escrita em "notes". Se o estado mostrar sinal de alerta na região (lesão recente, inchaço, travamento, falseio, dor noturna ou em piora), não carregue a região e diga em "notes" do bloco que é preciso avaliação com um profissional de saúde antes de treiná-la.`,
  tier: 'REASONING',
  methodology: ['STRENGTH'],
  state: ['identity', 'goals', 'preferences', 'training', 'bodyComposition'],
  input: strengthInputSchema,
  output: blockOutputSchema,
  validators: strengthValidators,
  maxCorrectionRounds: 3,
});
