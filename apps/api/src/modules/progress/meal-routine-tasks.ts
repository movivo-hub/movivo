import { z } from 'zod';

import { defineAgentTask, type Validator } from '../../core/agents/agent-task';
import { languageViolations } from '../planning/tasks/common';
import { numbersIn, unknownNumbers } from '../nutrition/meal-routine';
import { toneViolations } from './tasks';

export const dayReviewInputSchema = z.object({
  firstName: z.string().max(60).nullable(),
  dayType: z.enum(['TRAINING', 'REST']),
  strategy: z.string().max(24),
  targets: z.object({
    energyMinKcal: z.number(),
    energyMaxKcal: z.number(),
    proteinG: z.number(),
    waterMl: z.number(),
  }),
  consumed: z.object({
    energyKcal: z.number(),
    proteinG: z.number(),
    carbsG: z.number(),
    fatG: z.number(),
  }),
  waterMl: z.number().nullable(),
  meals: z
    .array(z.object({ label: z.string().max(40), energyKcal: z.number(), proteinG: z.number() }))
    .max(10),
  missingMeals: z.array(z.string().max(40)).max(8),
  closedBecause: z.enum(['ALL_LOGGED', 'END_OF_DAY']),
  last7DaysAverage: z
    .object({ days: z.number().int(), energyKcal: z.number(), proteinG: z.number() })
    .nullable(),
});
export type DayReviewInput = z.infer<typeof dayReviewInputSchema>;

export const DAY_PATTERNS = [
  'NONE',
  'LOW_PROTEIN',
  'UNDER_EATING',
  'OVER_TARGET',
  'LOW_WATER',
  'SKIPPED_MEALS',
] as const;

export const dayReviewOutputSchema = z.object({
  note: z.string().trim().min(10).max(420),
  pattern: z.enum(DAY_PATTERNS),
});
export type DayReviewOutput = z.infer<typeof dayReviewOutputSchema>;

export const dayReviewValidators: Validator<DayReviewInput, DayReviewOutput>[] = [
  (input, output) => {
    const extras = unknownNumbers(output.note, [
      ...numbersIn(input),
      input.targets.proteinG - input.consumed.proteinG,
      input.targets.energyMinKcal - input.consumed.energyKcal,
      input.targets.energyMaxKcal - input.consumed.energyKcal,
    ]);
    return extras.length > 0
      ? [{ path: 'note', message: `números fora dos dados do dia: ${extras.join(', ')}` }]
      : [];
  },
  (_input, output) =>
    languageViolations(output.note, 'note').concat(
      toneViolations([{ path: 'note', text: output.note }]),
    ),
];

export const dayReviewTask = defineAgentTask<DayReviewInput, DayReviewOutput>({
  id: 'nutrition.review_day',
  role: 'Nutricionista da MOVIVO, acompanhando a alimentação do aluno todos os dias com olhar de saúde e de resultado, como um nutricionista humano faria.',
  instructions: `Leia o dia alimentar do aluno e escreva a observação que acompanha o resumo (o bloco de números é inserido pelo sistema).

Regras:
1. 2 a 3 frases, na sua voz. Comece pelo que foi BEM (consistência, proteína no alvo, boa distribuição, água) e depois, no máximo, UM ajuste prático e específico para amanhã (ex.: onde encaixar os gramas de proteína que faltaram, adiantar o lanche da tarde, levar a água na bolsa).
2. Compare com a meta do tipo de dia ("dayType", "targets") e com a tendência ("last7DaysAverage"). Faixa de energia é faixa, não número exato: dentro ou perto dela está bom. Dia sem todas as refeições registradas ("missingMeals"): trate como registro incompleto, não como falha dele, e não conclua que comeu pouco.
3. Cite apenas números que vieram em "consumed", "targets", "waterMl", "meals" ou "last7DaysAverage" (ou a diferença entre eles). Nada de calorias inventadas.
4. "pattern": o padrão mais relevante do dia (LOW_PROTEIN, UNDER_EATING, OVER_TARGET, LOW_WATER, SKIPPED_MEALS) ou NONE se o dia foi bom. Um dia isolado não é padrão: com poucos dados, NONE.
5. Pense como nutricionista: qualidade do prato além dos macros, sem terrorismo nutricional nem alimento proibido, sem culpa. Estratégia de restrição energética: nunca estimule comer menos que a meta. Sem diagnóstico, sem suplemento, sem promessa.`,
  tier: 'STANDARD',
  methodology: ['NUTRITION', 'COMMUNICATION'],
  state: ['goals', 'restrictions', 'preferences', 'memory'],
  input: dayReviewInputSchema,
  output: dayReviewOutputSchema,
  validators: dayReviewValidators,
  maxCorrectionRounds: 2,
});
