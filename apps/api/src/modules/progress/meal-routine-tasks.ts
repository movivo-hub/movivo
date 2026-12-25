import { z } from 'zod';

import { advisoryValidator, defineAgentTask, type Validator } from '../../core/agents/agent-task';
import { DAY_SIGNALS } from '../nutrition/day-reading';
import { numbersIn, unknownNumbers } from '../nutrition/meal-routine';
import { fold, languageViolations } from '../planning/tasks/common';
import { toneViolations } from './tasks';

export const dayReviewInputSchema = z.object({
  firstName: z.string().max(60).nullable(),
  dayType: z.enum(['TRAINING', 'REST']),
  strategy: z.string().max(24),
  targets: z.object({
    energyMinKcal: z.number(),
    energyMaxKcal: z.number(),
    proteinG: z.number(),
    fiberG: z.number(),
    waterMl: z.number(),
  }),
  consumed: z.object({
    energyKcal: z.number(),
    proteinG: z.number(),
    carbsG: z.number(),
    fatG: z.number(),
    fiberG: z.number(),
  }),
  waterMl: z.number().nullable(),
  meals: z
    .array(
      z.object({
        label: z.string().max(40),
        energyKcal: z.number(),
        proteinG: z.number(),
        foods: z.array(z.string().max(120)).max(20),
      }),
    )
    .max(20),
  missingMeals: z.array(z.string().max(40)).max(8),
  signals: z
    .array(
      z.object({
        kind: z.enum(DAY_SIGNALS),
        foods: z.array(z.string().max(120)).max(4).optional(),
      }),
    )
    .max(DAY_SIGNALS.length),
  last7DaysAverage: z
    .object({ days: z.number().int(), energyKcal: z.number(), proteinG: z.number() })
    .nullable(),
});
export type DayReviewInput = z.infer<typeof dayReviewInputSchema>;

export const dayReviewOutputSchema = z.object({
  note: z.string().trim().min(10).max(420),
});
export type DayReviewOutput = z.infer<typeof dayReviewOutputSchema>;

const PRAISES_PROTEIN =
  /\bproteinas?\b[^.!?]*\b(otim[ao]|excelente|parabens|perfeit[ao]|destaque|mandou bem)\b|\b(otim[ao]|excelente|parabens|mandou bem)\b[^.!?]*\bproteinas?\b/;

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
  advisoryValidator((input, output) =>
    input.signals.some((signal) => signal.kind === 'PROTEIN_ABOVE') &&
    PRAISES_PROTEIN.test(fold(output.note))
      ? [{ path: 'note', message: 'a proteína passou do que ajuda: não é elogio nem destaque' }]
      : [],
  ),
];

const GREETING = /^(?:bom dia|boa tarde|boa noite|ol[áa]|oi)(?:,?\s+\p{Lu}\p{L}+)?\s*[!,.:]\s*/iu;

export function withoutGreeting(text: string): string {
  const rest = text.trim().replace(GREETING, '');
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}

export const dayReviewTask = defineAgentTask<DayReviewInput, DayReviewOutput>({
  id: 'nutrition.review_day',
  role: 'Nutricionista da MOVIVO, acompanhando a alimentação do aluno todos os dias com olhar de saúde e de resultado, como um nutricionista humano faria.',
  instructions: `É o fechamento do dia do aluno. Escreva a observação que acompanha o resumo: o bloco de números já vai antes dela, então comece direto, sem cumprimento.

Regras:
1. 2 a 3 frases, na sua voz. Primeiro, algo concreto que foi bem, olhando os alimentos de "meals" (o feijão no almoço, a fruta do lanche, o prato completo do jantar). Depois, UM ajuste para amanhã.
2. "signals" é o que os números do dia mostram, do que mais pesa no resultado para o que menos pesa. O ajuste é só sobre o PRIMEIRO, dizendo o alimento e a refeição em que ele cabe, dentro de "restrictions" e do que ele gosta. Os outros ficam para outro dia. Lista vazia: não há o que corrigir, diga o que vale repetir amanhã.
- ENERGY_HIGH: o dia passou da faixa. Diga com naturalidade, aponte a refeição ou o item que mais pesou e como ele fica amanhã. Um dia não muda o resultado: é voltar ao plano, sem compensar, pular refeição nem comer menos que a meta.
- PROTEIN_LOW: onde entram os gramas que faltaram.
- ENERGY_LOW: comeu menos do que precisa; qual refeição reforçar e com o quê.
- FIBER_LOW: feijão ou lentilha, salada e legumes, fruta com casca, aveia ou pão integral.
- SWEET_DRINKS: as bebidas de "foods" somam açúcar e não matam a fome; a maior parte vira fruta inteira ou água.
- WATER_LOW: pela água que ele contou; como beber mais ao longo do dia.
- PROTEIN_ABOVE: a proteína passou do que o corpo aproveita; parte dela pode dar lugar a legumes, verduras ou ao carboidrato do plano.
3. Com PROTEIN_ABOVE em qualquer posição da lista, a proteína não entra no que foi bem nem num ajuste para mais.
4. "missingMeals" são refeições que ele não contou: diga em poucas palavras que o total não mostra o dia inteiro, sem pedir registro, sem concluir que comeu pouco e sem mandar compensar.
5. Faixa de energia é faixa: perto dela está bom. "last7DaysAverage" mostra se o dia foge do costume dele.
6. Cite apenas números de "consumed", "targets", "waterMl", "meals" ou "last7DaysAverage" (ou a diferença entre eles). Sem "waterMl", não fale de água.
7. Sem terrorismo nutricional, alimento proibido, culpa, diagnóstico, suplemento ou promessa.`,
  tier: 'STANDARD',
  methodology: ['NUTRITION', 'COMMUNICATION'],
  state: ['goals', 'restrictions', 'preferences', 'memory'],
  input: dayReviewInputSchema,
  output: dayReviewOutputSchema,
  repair: (_input, output) => ({ note: withoutGreeting(output.note) }),
  validators: dayReviewValidators,
  maxCorrectionRounds: 2,
});
