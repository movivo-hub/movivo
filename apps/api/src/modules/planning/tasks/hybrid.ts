import { z } from 'zod';

import {
  coachedModalitySchema,
  combinedSessionsPlanSchema,
  planSessionSchema,
  trainingPlanStructureSchema,
  type PlanSession,
  type TrainingPlanStructure,
} from '@movivo/shared';

import { defineAgentTask, type Validator, type Violation } from '../../../core/agents/agent-task';
import { checkTrainingPlan, type PlanCheckContext } from '../calc/plan-check';
import { hybridRules, runningRules } from '../calc/params';
import { blockOutputSchema } from './blocks';
import {
  internalLanguageViolations,
  outputLanguageViolations,
  weekdayMentionViolations,
  BODY_COMPOSITION_RULE,
  PROFESSIONAL_INSTRUCTION_RULE,
  STUDENT_TEXT_RULE,
  professionalInstructionSchema,
} from './common';
import { WEEK_RECONCILIATION_DRAFT } from './draft-formats';

export const hybridInputSchema = z.object({
  blocks: z
    .array(
      z.object({
        modality: coachedModalitySchema,
        priority: z.number().int().min(1).max(3),
        block: blockOutputSchema,
      }),
    )
    .min(1)
    .max(3),
  externalSessions: z.array(planSessionSchema).max(3),
  availability: z.object({
    maxSessionsPerWeek: z.number().int().min(1).max(14),
    windows: z
      .array(
        z.object({
          weekday: z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN']),
          slot: z.enum(['MORNING', 'AFTERNOON', 'EVENING', 'ANY']),
          maxMinutes: z.number().int(),
        }),
      )
      .max(21),
    externalFixedDays: z.record(
      z.string(),
      z.array(z.enum(['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'])),
    ),
  }),
  recentWeeklyLoad: z.number().nullable(),
  startsOn: z.iso.date(),
  runningLevel: z.enum(['BEGINNER', 'INTERMEDIATE', 'ADVANCED']),
  combined: combinedSessionsPlanSchema.optional(),
  professionalInstruction: professionalInstructionSchema,
});
export type HybridInput = z.infer<typeof hybridInputSchema>;

export const hybridOutputSchema = trainingPlanStructureSchema;
export type HybridOutput = TrainingPlanStructure;

export function planCheckContext(
  input: HybridInput,
  params: Parameters<typeof hybridRules>[0],
  runningParams: Parameters<typeof runningRules>[0],
): PlanCheckContext {
  return {
    windows: input.availability.windows,
    maxSessionsPerWeek: input.availability.maxSessionsPerWeek,
    externalFixedDays: input.availability.externalFixedDays,
    focus: input.blocks.map((b) => b.modality),
    rules: hybridRules(params),
    minEasyDaysBetweenIntense: Math.max(
      0,
      runningRules(runningParams, input.runningLevel).minEasyDaysBetweenQuality ?? 1,
    ),
    recentWeeklyLoad: input.recentWeeklyLoad,
    startsOn: input.startsOn,
  };
}

const sameContent = (a: PlanSession, b: PlanSession) =>
  JSON.stringify(a.content) === JSON.stringify(b.content);

export const hybridValidators: Validator<HybridInput, HybridOutput>[] = [
  (input, output) => {
    const violations: Violation[] = [];
    const original = new Map<string, PlanSession>();
    for (const { block } of input.blocks) for (const s of block.sessions) original.set(s.key, s);
    for (const s of input.externalSessions) original.set(s.key, s);

    output.sessions.forEach((session, index) => {
      const source = original.get(session.key);
      if (!source) {
        violations.push({
          path: `sessions.${index}.key`,
          message: `a sessão "${session.key}" não existe nos blocos recebidos`,
        });
        return;
      }
      if (!sameContent(session, source)) {
        violations.push({
          path: `sessions.${index}.content`,
          message: `o conteúdo da sessão "${session.key}" não pode ser alterado (ajuste frequência, prioridade ou fases)`,
        });
      }
      if (session.weeklyFrequency > source.weeklyFrequency) {
        violations.push({
          path: `sessions.${index}.weeklyFrequency`,
          message: `a frequência de "${session.key}" não pode aumentar (veio ${source.weeklyFrequency})`,
        });
      }
    });
    for (const external of input.externalSessions) {
      const placed = output.sessions.find((s) => s.key === external.key);
      if (!placed) {
        violations.push({
          path: 'sessions',
          message: `o esporte externo "${external.key}" precisa continuar no plano`,
        });
      } else if (placed.weeklyFrequency !== external.weeklyFrequency) {
        violations.push({
          path: 'sessions',
          message: `a frequência do esporte externo "${external.key}" não é negociável`,
        });
      }
    }
    return violations;
  },

  (input, output, context) =>
    checkTrainingPlan(
      output,
      planCheckContext(input, context.methodology.HYBRID, context.methodology.RUNNING),
    ),

  (_input, output) => weekdayMentionViolations([{ path: 'summary', text: output.summary }]),

  (_input, output) => outputLanguageViolations(output),

  (_input, output) => internalLanguageViolations(output),
];

export const hybridTask = defineAgentTask<HybridInput, HybridOutput>({
  id: 'hybrid.reconcile_week',
  role: 'Planejador híbrido da MOVIVO. Você junta musculação, corrida, HYROX e o esporte que o aluno já pratica num único plano que cabe na semana real dele, controlando fadiga e interferência entre as modalidades com autonomia, partindo da metodologia e otimizando pelo que a ciência indica para o objetivo do aluno.',
  instructions: `Reconcilie os blocos recebidos num plano único e viável.

Regras:
1. NÃO reescreva o conteúdo das sessões: cada sessão mantém o "key" e o "content" recebidos. Você pode reduzir "weeklyFrequency", mudar "priority", ajustar estimatedRpe/estimatedMinutes de forma coerente e escolher o que sai quando a semana não comporta.
2. Esporte externo (externalSessions) entra no plano exatamente como veio; os dias fixos dele não mudam. O MOVIVO planeja EM VOLTA dele.
3. Parta das regras de interferência da metodologia HYBRID (espaço entre inferiores pesados e corrida intensa, dias de descanso, uma sessão por janela) como norte. Quando algo precisar sair, corte primeiro as complementares, depois as importantes; sessão-chave só sai em último caso.
3b. SESSÃO COMBINADA: em "combinations", você pode juntar uma sessão de musculação e uma de corrida na MESMA janela, uma em seguida da outra (a primeira chave é feita antes). Se "combined" vier preenchido, a estratégia pediu "combined.perWeek" sessões combinadas por semana e os blocos já trouxeram sessões curtas para isso: forme os pares com essas sessões (de preferência musculação + corrida leve) e use weeklyFrequency para dizer quantas vezes por semana o par acontece. Mesmo sem "combined", combine quando for a melhor forma de caber a semana. Cada par soma no máximo o tempo da maior janela do aluno em "availability.windows"; evite juntar inferiores pesados com corrida intensa. Sem pares, omita "combinations".
4. Não passe de "maxSessionsPerWeek" sessões próprias por semana e garanta que cada modalidade em foco mantém ao menos uma sessão.
5. modalityPriorities: reflita a prioridade recebida de cada modalidade (1 = principal). phases: organize o plano em fases coerentes, com semanas de recuperação quando a metodologia pedir. summary: 3 a 4 frases claras (no máximo 500 caracteres no total) que expliquem como as modalidades convivem na semana, sem prometer resultado e SEM citar dias da semana (segunda, terça, sábado…): quem define os dias é a agenda do aluno, calculada pelo sistema depois deste plano; fale em quantidade de sessões e na ordem A, B, C; se houver sessão combinada, diga que as duas partes são feitas em sequência, no mesmo treino.
6. Nunca "compense" sessão perdida empilhando treinos; a semana é o que cabe.
7. ${BODY_COMPOSITION_RULE}
8. ${PROFESSIONAL_INSTRUCTION_RULE}
9. ${STUDENT_TEXT_RULE} Vale para summary, fases e sessões.`,
  tier: 'REASONING',
  reasoningEffort: 'high',
  draftFormat: WEEK_RECONCILIATION_DRAFT,
  methodology: ['HYBRID', 'RUNNING'],
  state: ['goals', 'availability', 'training', 'bodyComposition'],
  input: hybridInputSchema,
  output: hybridOutputSchema,
  validators: hybridValidators,
  maxCorrectionRounds: 2,
});
