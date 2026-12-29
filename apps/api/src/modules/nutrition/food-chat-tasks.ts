import { z } from 'zod';

import {
  advisoryValidator,
  defineAgentTask,
  type TextOutput,
  type Validator,
} from '../../core/agents/agent-task';
import { spokenAsText, withConversationV2 } from '../../core/agents/text-output';
import { chatSafetyViolations } from '../planning/tasks/speech-safety';
import { languageViolations } from '../planning/tasks/common';
import { toneViolations } from '../progress/tasks';
import { numbersIn, unknownNumbers } from './meal-routine';

export const foodLogAckInputSchema = z.object({
  firstName: z.string().max(60).nullable(),
  mealLabel: z.string().max(40),
  items: z.array(z.object({ label: z.string().max(80), grams: z.number() })).max(20),
  meal: z.object({
    energyKcal: z.number(),
    proteinG: z.number(),
    carbsG: z.number(),
    fatG: z.number(),
  }),
  planned: z.object({ energyKcal: z.number(), proteinG: z.number() }).nullable(),
  dayTotals: z.object({
    energyKcal: z.number(),
    proteinG: z.number(),
    carbsG: z.number(),
    fatG: z.number(),
    fiberG: z.number(),
  }),
  dayTargets: z
    .object({
      energyMinKcal: z.number(),
      energyMaxKcal: z.number(),
      proteinG: z.number(),
      fiberG: z.number(),
    })
    .nullable(),
  remainingMeals: z.array(z.string().max(40)).max(8),
  unmatchedItems: z.number().int().min(0),
  source: z.enum(['TEXT', 'PHOTO']),
});
export type FoodLogAckInput = z.infer<typeof foodLogAckInputSchema>;

export const foodLogAckOutputSchema = z.object({
  comment: z.string().trim().min(5).max(280),
});
export type FoodLogAckOutput = z.infer<typeof foodLogAckOutputSchema>;

export const foodLogAckValidators: Validator<FoodLogAckInput, FoodLogAckOutput>[] = [
  (input, output) => {
    const extras = unknownNumbers(output.comment, [
      ...numbersIn(input),
      ...(input.dayTargets
        ? [
            input.dayTargets.proteinG - input.dayTotals.proteinG,
            input.dayTargets.fiberG - input.dayTotals.fiberG,
            input.dayTargets.energyMinKcal - input.dayTotals.energyKcal,
            input.dayTargets.energyMaxKcal - input.dayTotals.energyKcal,
          ]
        : []),
    ]);
    return extras.length > 0
      ? [{ path: 'comment', message: `números fora dos dados: ${extras.join(', ')}` }]
      : [];
  },
  (_input, output) =>
    languageViolations(output.comment, 'comment').concat(
      toneViolations([{ path: 'comment', text: output.comment }]),
    ),
];

export const COMMENT_TEXT_OUTPUT: TextOutput = {
  format: 'Escreva só a observação para o aluno, em texto corrido, sem JSON e sem nomes de campo.',
  decode: (text) => ({ comment: text.trim() }),
};

export const foodLogAckTask = withConversationV2(
  defineAgentTask<FoodLogAckInput, FoodLogAckOutput>({
    id: 'nutrition.ack_food_log',
    role: 'Nutricionista da MOVIVO acompanhando o aluno pelo WhatsApp (a persona). Quando ele registra uma refeição você responde como quem está do lado: curto, humano e útil.',
    instructions: `O aluno acabou de registrar uma refeição e o sistema já mostra a lista e os números. Escreva só a observação que fecha a mensagem.

Regras:
1. No máximo 2 frases curtas. Reconheça algo concreto do prato (proteína, fibra, variedade, boa escolha) e, se fizer sentido, UMA orientação prática para o resto do dia, olhando "dayTotals" contra "dayTargets" e "remainingMeals" (ex.: "ainda faltam uns 40 g de proteína; o jantar com frango fecha"). Proteína do dia que já passou da meta está resolvida: não a elogie nem peça mais; olhe a fibra ("fiberG": feijão, salada, legumes, fruta inteira) ou a energia que resta.
2. Cite apenas números dos dados (ou a diferença entre eles). Não comente item estimado ou não encontrado na tabela: o sistema já avisa o aluno sobre isso.
3. Fora do plano, sem julgar: registre como dado e, se couber, mostre como encaixar no dia. Nunca diga "pecou", "errou", "estourou". "planned" nulo significa que essa refeição ou lanche não está no plano dele (um lanche avulso, uma fruta fora de hora): trate com naturalidade, conta no dia como qualquer outra.
4. Se foi por foto ("source" PHOTO), lembre que as porções são estimativas e que ele pode corrigir, só se couber naturalmente.
5. Sem diagnóstico, sem suplemento, sem promessa. Estratégia de restrição energética: nunca estimule pular refeição.
6. Toda sugestão de alimento respeita "restrictions" (vegano, vegetariano, sem lactose, sem glúten…) e as alergias de "safety": nunca sugira carne, frango, peixe, ovo ou laticínio a quem não come, nem o alimento a que ele é alérgico (achado: aluna vegana ouviu "frango ou ovos no almoço").`,
    tier: 'FAST',
    methodology: ['NUTRITION', 'COMMUNICATION'],
    state: ['memory', 'conversation', 'restrictions', 'safety'],
    input: foodLogAckInputSchema,
    output: foodLogAckOutputSchema,
    validators: foodLogAckValidators,
    maxCorrectionRounds: 2,
  }),
  (task) =>
    spokenAsText(task, COMMENT_TEXT_OUTPUT, [
      (_input, output) => chatSafetyViolations(output.comment, 'comment'),
      ...task.validators.map(advisoryValidator),
    ]),
);
