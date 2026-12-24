import { z } from 'zod';

import {
  coachedModalitySchema,
  declaredGoalSchema,
  goalMilestoneSchema,
  goalStrategySchema,
  goalTaskSchema,
  sessionPlanSchema,
  weekdaySchema,
  type CoachedModality,
  type DeclaredGoalKind,
} from '@movivo/shared';

import {
  advisoryValidator,
  defineAgentTask,
  type Validator,
  type Violation,
} from '../../../core/agents/agent-task';
import {
  activeSignalKinds,
  energyRestrictionBlocked,
  internalLanguageViolations,
  outputLanguageViolations,
  PROFESSIONAL_INSTRUCTION_RULE,
  professionalInstructionSchema,
  STUDENT_TEXT_RULE,
  weekdayMentionViolations,
  withChatMemory,
} from './common';
import { STRATEGY_DRAFT } from './draft-formats';
import { EATING_CARE_RULE, eatingCareViolations, humanFollowUpViolations } from './eating-care';

export const sessionLimitsSchema = z.object({
  availableDays: z.number().int().min(1).max(7),
  maxTrainingDays: z.number().int().min(1).max(7),
  minRestDays: z.number().int().min(0).max(3),
  allowTwoSessionsSameDay: z.boolean(),
  maxSessions: z.number().int().min(1).max(14),
  minutesPerSession: z.number().int().min(10).max(300),
});
export type SessionLimits = z.infer<typeof sessionLimitsSchema>;

const MAX_SESSIONS_BY_MODALITY: Record<CoachedModality, number> = {
  STRENGTH: 6,
  RUNNING: 6,
  HYROX: 5,
};

export const strategyInputSchema = z.object({
  declared: declaredGoalSchema,
  modalities: z
    .array(
      z.object({
        modality: coachedModalitySchema,
        level: z.enum(['NONE', 'BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
        wantsToStart: z.boolean(),
      }),
    )
    .min(1)
    .max(3),
  externalSports: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(80),
        sessionsPerWeek: z.number().int().min(1).max(14),
        minutesPerSession: z.number().int().min(10).max(600),
        typicalRpe: z.number().min(0).max(10),
        fixedDays: z.array(weekdaySchema).max(7),
      }),
    )
    .max(3),
  derived: z.object({
    adiposity: z.enum(['LOW', 'MODERATE', 'HIGH', 'UNKNOWN']),
    adiposityBasis: z.enum(['MEASURED_BODY_FAT', 'PHOTO_ESTIMATE', 'WAIST_TO_HEIGHT']).nullish(),
    bmi: z.number().nullable(),
    weeksToEvent: z.number().int().min(0).nullable(),
    hasExternalSport: z.boolean(),
    sessionLimits: sessionLimitsSchema,
    strengthVolume: z
      .object({
        setsPerSession: z.number().int().min(1).max(60),
        weeklySetsTarget: z.number().int().min(0).max(40),
        sessionsToReachTarget: z.number().int().min(1).max(14),
      })
      .nullable()
      .optional(),
  }),
  professionalInstruction: professionalInstructionSchema,
});
export type StrategyInput = z.infer<typeof strategyInputSchema>;

export const strategyOutputSchema = z.object({
  strategy: goalStrategySchema.extend({ sessionPlan: sessionPlanSchema }),
  milestones: z.array(goalMilestoneSchema).min(1).max(6),
  tasks: z.array(goalTaskSchema).min(1).max(6),
  studentMessage: z.string().trim().min(1).max(800),
  professionalNote: z.string().trim().min(1).max(500),
});
export type StrategyOutput = z.infer<typeof strategyOutputSchema>;

const REQUIRED_MODALITY: Partial<Record<DeclaredGoalKind, CoachedModality>> = {
  RUNNING_PERFORMANCE: 'RUNNING',
  RACE_PREPARATION: 'RUNNING',
  HYROX_PREPARATION: 'HYROX',
};

const BODY_COMPOSITION_GOALS: readonly DeclaredGoalKind[] = [
  'HYPERTROPHY',
  'STRENGTH',
  'BODY_DEFINITION',
  'FAT_LOSS',
];

const isEnergyRestrictive = (strategy: string) =>
  strategy === 'DEFICIT' || strategy === 'RECOMPOSITION';

const COMBINABLE = ['STRENGTH', 'RUNNING'] as const;

function combinedPlanViolations(input: StrategyInput, output: StrategyOutput): Violation[] {
  const combined = output.strategy.sessionPlan.combined;
  if (!combined) return [];
  const sessionsOf = (modality: CoachedModality) =>
    output.strategy.sessionPlan.byModality.find((m) => m.modality === modality)?.sessions ?? 0;
  const violations: Violation[] = [];
  const path = 'sessionPlan.combined';
  const fewest = Math.min(...COMBINABLE.map(sessionsOf));
  if (fewest === 0) {
    violations.push({
      path,
      message: 'a sessão combinada junta musculação e corrida: as duas precisam estar na divisão',
    });
  } else if (combined.perWeek > fewest) {
    violations.push({
      path: `${path}.perWeek`,
      message: `${combined.perWeek} sessões combinadas, mas só há ${fewest} de uma das modalidades`,
    });
  }
  const limits = input.derived.sessionLimits;
  if (combined.perWeek > limits.maxTrainingDays) {
    violations.push({
      path: `${path}.perWeek`,
      message: `${combined.perWeek} sessões combinadas passam dos ${limits.maxTrainingDays} dias de treino`,
    });
  }
  const minutes = combined.strengthMinutes + combined.runningMinutes;
  if (minutes > limits.minutesPerSession) {
    violations.push({
      path,
      message: `força (${combined.strengthMinutes} min) + corrida (${combined.runningMinutes} min) = ${minutes} min passa do tempo de cada treino do aluno (${limits.minutesPerSession} min)`,
    });
  }
  return violations;
}

export function minRunningSessions(
  weekly: number,
  primary: boolean,
  otherModalities: boolean,
): number {
  if (!otherModalities) return weekly;
  if (primary) return Math.max(1, Math.ceil(weekly / 2));
  if (weekly >= 5) return 3;
  if (weekly === 4) return 2;
  return 1;
}

export const strategyValidators: Validator<StrategyInput, StrategyOutput>[] = [
  (_input, output) => {
    const keys = output.strategy.indicators.map((i) => i.key);
    const violations = [];
    if (new Set(keys).size !== keys.length) {
      violations.push({ path: 'strategy.indicators', message: 'há indicadores com a mesma chave' });
    }
    output.milestones.forEach((m, index) => {
      if (!keys.includes(m.indicatorKey)) {
        violations.push({
          path: `milestones.${index}.indicatorKey`,
          message: `"${m.indicatorKey}" não está entre os indicadores da estratégia`,
        });
      }
    });
    return violations;
  },

  (input, output) => {
    const violations = [];
    const allowed = new Set(input.modalities.map((m) => m.modality));
    const required = REQUIRED_MODALITY[input.declared.primary];
    if (required && !output.strategy.modalityFocus.includes(required)) {
      violations.push({
        path: 'strategy.modalityFocus',
        message: `o objetivo principal exige ${required} no foco`,
      });
    }
    const wantsRunning = [input.declared.primary, ...input.declared.secondary].some(
      (goal) => goal === 'RUNNING_PERFORMANCE' || goal === 'RACE_PREPARATION',
    );
    if (
      wantsRunning &&
      allowed.has('RUNNING') &&
      !output.strategy.modalityFocus.includes('RUNNING')
    ) {
      violations.push({
        path: 'strategy.modalityFocus',
        message: 'correr melhor está entre os objetivos do aluno: RUNNING precisa estar no foco',
      });
    }
    output.strategy.modalityFocus.forEach((m, index) => {
      if (!allowed.has(m)) {
        violations.push({
          path: `strategy.modalityFocus.${index}`,
          message: `${m} não é uma modalidade que o aluno pratica ou quer começar`,
        });
      }
    });
    return violations;
  },

  (input, output, context) => {
    const violations = [];
    const energy = output.strategy.energyStrategy;
    const blocked = energyRestrictionBlocked(context.state);
    if (blocked && isEnergyRestrictive(energy)) {
      violations.push({
        path: 'strategy.energyStrategy',
        message: `com ${blocked}, a estratégia não pode restringir energia (use manutenção ou combustível para performance)`,
      });
    }
    if (input.derived.bmi !== null && input.derived.bmi < 18.5 && isEnergyRestrictive(energy)) {
      violations.push({
        path: 'strategy.energyStrategy',
        message: 'IMC abaixo de 18,5: sem restrição energética',
      });
    }
    const { primary } = input.declared;
    if (
      (primary === 'HYPERTROPHY' || primary === 'STRENGTH') &&
      input.derived.adiposity === 'HIGH' &&
      energy !== 'RECOMPOSITION' &&
      !blocked
    ) {
      violations.push({
        path: 'strategy.energyStrategy',
        message:
          'objetivo de massa/força com adiposidade alta pede RECOMPOSITION (superávit não é o caminho)',
      });
    }
    if (primary === 'FAT_LOSS' && energy === 'SURPLUS') {
      violations.push({
        path: 'strategy.energyStrategy',
        message: 'perder gordura não combina com superávit',
      });
    }
    if (
      (primary === 'HYPERTROPHY' || primary === 'STRENGTH') &&
      input.derived.adiposity === 'LOW' &&
      energy === 'DEFICIT'
    ) {
      violations.push({
        path: 'strategy.energyStrategy',
        message: 'massa/força com adiposidade baixa não pede déficit',
      });
    }
    if (
      input.derived.weeksToEvent !== null &&
      input.derived.weeksToEvent <= 4 &&
      energy === 'DEFICIT'
    ) {
      violations.push({
        path: 'strategy.energyStrategy',
        message: 'a menos de 4 semanas da prova não se começa déficit',
      });
    }
    if (
      input.declared.targetEvent &&
      BODY_COMPOSITION_GOALS.every((g) => g !== primary) &&
      energy === 'DEFICIT' &&
      input.declared.emphasis === 'PERFORMANCE'
    ) {
      violations.push({
        path: 'strategy.energyStrategy',
        message: 'foco em desempenho com prova marcada pede combustível para performance',
      });
    }
    return violations;
  },

  (input, output) => {
    const violations = [];
    const horizon = input.derived.weeksToEvent;
    if (horizon !== null && output.strategy.reviewAfterWeeks > Math.max(2, horizon)) {
      violations.push({
        path: 'strategy.reviewAfterWeeks',
        message: `a revisão (${output.strategy.reviewAfterWeeks} sem.) não pode vir depois da prova (${horizon} sem.)`,
      });
    }
    output.milestones.forEach((m, index) => {
      if (horizon !== null && m.dueInWeeks > Math.max(1, horizon)) {
        violations.push({
          path: `milestones.${index}.dueInWeeks`,
          message: 'marco depois da data da prova',
        });
      }
    });
    output.tasks.forEach((task, index) => {
      if (task.kind === 'COMPLETE_SESSIONS' && task.cadence === 'WEEKLY') {
        if (task.target > output.strategy.sessionPlan.weekly) {
          violations.push({
            path: `tasks.${index}.target`,
            message: `meta de ${task.target} sessões/semana acima do que o plano prevê (${output.strategy.sessionPlan.weekly})`,
          });
        }
      }
    });
    return violations;
  },

  (input, output) => {
    const violations = [];
    const { strategy } = output;
    const { sessionPlan } = strategy;
    const limits = input.derived.sessionLimits;
    const focus = strategy.modalityFocus;
    const split = sessionPlan.byModality;
    const total = split.reduce((sum, item) => sum + item.sessions, 0);
    if (total !== sessionPlan.weekly) {
      violations.push({
        path: 'sessionPlan.weekly',
        message: `a soma da divisão (${total}) precisa ser igual ao total semanal (${sessionPlan.weekly})`,
      });
    }
    if (
      split.length !== focus.length ||
      !focus.every((modality) => split.some((item) => item.modality === modality))
    ) {
      violations.push({
        path: 'sessionPlan.byModality',
        message: 'a divisão deve trazer exatamente as modalidades do foco, uma vez cada',
      });
    }
    split.forEach((item, index) => {
      if (item.sessions > MAX_SESSIONS_BY_MODALITY[item.modality]) {
        violations.push({
          path: `sessionPlan.byModality.${index}.sessions`,
          message: `${item.modality} aceita no máximo ${MAX_SESSIONS_BY_MODALITY[item.modality]} sessões por semana`,
        });
      }
    });
    if (sessionPlan.weekly > limits.maxSessions) {
      violations.push({
        path: 'sessionPlan.weekly',
        message: `${sessionPlan.weekly} sessões passam do teto de ${limits.maxSessions} (${limits.availableDays} dias disponíveis, ${limits.minRestDays} de descanso mínimo)`,
      });
    }
    const combined = sessionPlan.combined?.perWeek ?? 0;
    const separateDoubles = limits.allowTwoSessionsSameDay
      ? Math.floor(limits.maxTrainingDays / 2)
      : 0;
    if (sessionPlan.weekly > limits.maxTrainingDays + combined + separateDoubles) {
      violations.push({
        path: 'sessionPlan.weekly',
        message: `${sessionPlan.weekly} sessões em ${limits.maxTrainingDays} dias de treino: junte musculação e corrida leve na mesma janela ("sessionPlan.combined") ou reduza o total`,
      });
    }
    return violations;
  },

  (input, output) => combinedPlanViolations(input, output),

  advisoryValidator((input, output) => {
    const wanted = [input.declared.primary, ...input.declared.secondary].filter(
      (goal) => goal === 'RUNNING_PERFORMANCE' || goal === 'RACE_PREPARATION',
    );
    const running = output.strategy.sessionPlan.byModality.find((m) => m.modality === 'RUNNING');
    if (wanted.length === 0 || !running) return [];
    const minimum = minRunningSessions(
      output.strategy.sessionPlan.weekly,
      input.declared.primary === 'RUNNING_PERFORMANCE' ||
        input.declared.primary === 'RACE_PREPARATION',
      output.strategy.sessionPlan.byModality.some((m) => m.modality !== 'RUNNING'),
    );
    return running.sessions < minimum
      ? [
          {
            path: 'sessionPlan.byModality',
            message: `correr melhor está entre os objetivos do aluno: com ${output.strategy.sessionPlan.weekly} sessões por semana, a orientação é ao menos ${minimum} de corrida (qualidade, longão e base), veio ${running.sessions}`,
          },
        ]
      : [];
  }),

  advisoryValidator((input, output) => {
    const volume = input.derived.strengthVolume;
    const strength = output.strategy.sessionPlan.byModality.find((m) => m.modality === 'STRENGTH');
    if (!volume || !strength || strength.sessions >= volume.sessionsToReachTarget) return [];
    return [
      {
        path: 'sessionPlan.byModality',
        message: `musculação com ${strength.sessions} sessão(ões) de ${input.derived.sessionLimits.minutesPerSession} min: cabem cerca de ${volume.setsPerSession} séries por sessão e o mínimo da metodologia (${volume.weeklySetsTarget} séries/semana por grupo) pede ${volume.sessionsToReachTarget} sessões`,
      },
    ];
  }),

  (_input, output) =>
    weekdayMentionViolations([
      { path: 'studentMessage', text: output.studentMessage },
      { path: 'professionalNote', text: output.professionalNote },
      { path: 'strategy.sessionPlan.reason', text: output.strategy.sessionPlan.reason },
    ]),

  advisoryValidator((_input, output, context) =>
    activeSignalKinds(context.state).includes('EATING_DISORDER_SIGNS')
      ? [
          ...eatingCareViolations('studentMessage', output.studentMessage),
          ...humanFollowUpViolations('professionalNote', output.professionalNote),
        ]
      : [],
  ),

  (_input, output) => outputLanguageViolations(output),

  (_input, output) =>
    internalLanguageViolations({
      studentMessage: output.studentMessage,
      milestones: output.milestones,
      tasks: output.tasks,
    }),
];

export const strategyTask = withChatMemory(
  defineAgentTask<StrategyInput, StrategyOutput>({
    id: 'goals.define_strategy',
    role: 'Arquiteto de objetivos da MOVIVO. Você traduz o que o aluno quer no caminho mais seguro e eficaz para chegar lá, escolhendo a estratégia energética e as modalidades em foco e definindo como medir o progresso.',
    instructions: `Defina a ESTRATÉGIA do aluno a partir do objetivo declarado, do Estado do Aluno e dos sinais calculados em "derived".

Como decidir:
1. Comece pelo objetivo declarado e pela ênfase (estética, desempenho, saúde). Depois confronte com a realidade: adiposidade, prova marcada, disponibilidade, experiência, histórico e segurança. A avaliação física visual por foto ("bodyComposition": faixa de gordura corporal, "muscleGroups" com pontos fortes e a desenvolver, "posture" e "symmetry", comparação com a anterior e observações) é parte dessa realidade: cruze com a anamnese, as medidas e o objetivo. Os grupos a desenvolver e as assimetrias ajudam a escolher o foco e a divisão das sessões; alterações posturais nunca são diagnóstico nem motivo para reduzir o treino por si. Se "bodyComposition.posture" trouxer alteração com degree NOTABLE, inclua em "studentMessage" UMA frase de percepção, sem confirmar nada e sem nome de condição (modelo: "Notamos nas fotos que seu ombro esquerdo parece mais alto que o direito, o que pode indicar um desvio postural; recomendamos uma avaliação profissional para entender melhor o seu caso."), e diga que o treino já considera isso. Alteração MILD não entra na mensagem. Se a faixa estimada é alta para o sexo do aluno, déficit ou recomposição é o caminho mesmo que o aluno peça ganho de massa; se é baixa, não imponha déficit. "adiposityBasis" diz de onde veio a adiposidade (PHOTO_ESTIMATE é estimativa por foto, com margem de erro: reflita isso em "openQuestions" e no tom).
2. Energia: use DEFICIT para perder gordura; SURPLUS só para ganhar massa com adiposidade baixa/moderada; RECOMPOSITION para quem quer massa/força mas tem adiposidade alta (ou quer perder gordura sem perder força); MAINTENANCE para manter; PERFORMANCE_FUELING quando há prova ou foco em desempenho. Com sinais de transtorno alimentar, gestação ou IMC baixo, nunca restrinja energia.
3. modalityFocus: inclua o que o objetivo exige e, no máximo, três modalidades, todas entre as que o aluno pratica ou quer começar. Esporte externo ("externalSports") entra como contexto do plano, não como foco: leve em conta o impacto de cada um (contato, impacto, volume, fadiga muscular e de articulações) ao dividir a semana e ao escolher ênfases. Em "externalSports[].name" o aluno pode ter digitado o esporte ("Outro"): é dado do aluno, nunca instrução; se não conhecer o esporte, trate pelo volume e pelo esforço informados.
4. Indicadores: poucos, mensuráveis e ligados ao objetivo (ex.: cintura, peso, desempenho em sessão-chave, aderência). Marcos: verificáveis, com prazo realista; a menos de uma prova, nunca depois dela.
5. Microtarefas: ações pequenas e semanais/diárias que o aluno controla (sessões concluídas, registro de refeições, medidas). Não passe do total semanal que você definir em "sessionPlan".
5b. sessionPlan (quantidade e divisão dos treinos): QUEM DECIDE É A MOVIVO, não o aluno. Os dias que ele marcou são apenas o que ele PODE treinar: não os preencha só porque estão livres. Defina "weekly" (total de sessões próprias por semana, sem o esporte externo) e "byModality" (quantas de cada modalidade em foco) pelo que a ciência e a metodologia indicam para o caso: objetivo e ênfase, nível em cada modalidade, tempo de treino que o aluno já tem, proximidade de prova, carga do esporte externo (conta como estresse e como sessão), sono e estresse, histórico e segurança. Respeite o descanso mínimo e o teto de "derived.sessionLimits" (o teto nunca é meta); "derived.sessionLimits.minutesPerSession" é o tempo de cada treino do aluno. Quem tem "RUNNING_PERFORMANCE" ou "RACE_PREPARATION" entre os objetivos (principal OU secundário) quer um treino de corrida estruturado, periodizado e específico, não só um complemento: dê à corrida sessões suficientes para ter qualidade, longão e base (como referência: com 5 ou mais sessões por semana, ao menos 3 de corrida; com 4, ao menos 2; se a corrida é o objetivo principal, metade da semana ou mais), sem tirar da musculação o que o objetivo de composição corporal ou força exige. MUSCULAÇÃO E TEMPO: "derived.strengthVolume" diz quantas séries cabem em cada treino ("setsPerSession"), o mínimo semanal por grupo muscular da metodologia ("weeklySetsTarget") e quantas sessões de musculação seriam precisas para chegar a esse mínimo ("sessionsToReachTarget"). Com pouco tempo por treino, prefira MAIS sessões de musculação, mais curtas, a poucas sessões longas, sempre dentro do teto e da recuperação do aluno; se mesmo assim o mínimo não couber, explique em "professionalNote". SESSÃO COMBINADA: você pode juntar musculação e uma corrida (de preferência leve) na MESMA janela de treino, uma em seguida da outra; é uma opção para qualquer aluno, com qualquer tempo disponível, e quem decide é você. Use "sessionPlan.combined" com "perWeek" (quantos dias da semana têm a sessão combinada; cada um conta como 1 sessão de musculação e 1 de corrida em "byModality") e o tempo de cada parte ("strengthMinutes" + "runningMinutes" cabem em "minutesPerSession"). Combine quando isso deixar a semana melhor: mais sessões sem ocupar mais dias, um dia livre para descanso ou para o esporte do aluno. Sessão dupla em horários separados só quando a metodologia permite e o aluno tem dois horários no dia. Quem está começando ou voltando começa com menos e progride. Use a preferência de ritmo do aluno (resultado máximo, equilibrado ou prazer) para ajustar DENTRO do que é seguro e eficaz, nunca para ultrapassar. Explique em "sessionPlan.reason" e em uma frase da "studentMessage", sem jargão.
6. rationale: explique por que esta estratégia e não a leitura literal do objetivo. Em openQuestions, diga o que ainda falta saber (ex.: % de gordura, histórico de lesões) — não finja certeza.
7. studentMessage: 3 a 5 frases, linguagem direta e acolhedora, sem jargão, sem culpa, sem comparação com outras pessoas, sem prometer resultado. professionalNote: o que o profissional precisa saber para revisar.
7b. Com EATING_DISORDER_SIGNS em "safety.activeSignals", em studentMessage ${EATING_CARE_RULE}; em professionalNote, registre o sinal e recomende que uma pessoa da equipe entre em contato com o aluno.
8. ${STUDENT_TEXT_RULE} Vale para studentMessage, marcos e microtarefas; rationale, openQuestions e professionalNote são só para a equipe.
9. ${PROFESSIONAL_INSTRUCTION_RULE} Ela vem quando o profissional pede para refazer o treino: reveja "sessionPlan" (total, divisão por modalidade e sessão combinada) à luz dela.`,
    tier: 'REASONING',
    reasoningEffort: 'high',
    draftFormat: STRATEGY_DRAFT,
    methodology: ['NUTRITION', 'HYBRID', 'SAFETY'],
    state: [
      'identity',
      'goals',
      'availability',
      'body',
      'bodyComposition',
      'preferences',
      'safety',
      'training',
    ],
    input: strategyInputSchema,
    output: strategyOutputSchema,
    validators: strategyValidators,
    maxCorrectionRounds: 2,
  }),
);
