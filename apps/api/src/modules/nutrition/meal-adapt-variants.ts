import { z } from 'zod';

import type { BehaviorFlags } from '@movivo/shared';

import { advisoryValidator, defineAgentTask, type AgentTask } from '../../core/agents/agent-task';
import { CONSTITUTION_V2 } from '../../core/agents/constitution';
import { chatSafetyViolations } from '../planning/tasks/speech-safety';
import {
  mealAdaptLanguageValidator,
  mealAdaptNumbersValidator,
  mealAdaptOutputSchema,
  mealAdaptShapeValidator,
  mealAdaptTask,
  registeredAllergens,
  type MealAdaptInput,
  type MealAdaptOutput,
} from './meal-adapt-task';

export const MEAL_ADAPT_V2_REPLY_MAX = 4_000;
const BRIEF_REPLY = 'voz da persona, 3 a 5 frases curtas';
const PROPORTIONAL_REPLY = 'voz da persona, do tamanho que o caso pede, em parágrafos curtos';

const OPEN_REQUEST = `8. Pedido de sugestão sem dizer que falta algum alimento ("me passa um lanche", "o que eu como antes do treino?"): use SUGGEST na hora, sem perguntar o que ele tem. Monte com alimentos das opções e das trocas do plano, fáceis de achar e de preparar, e termine "reply" dizendo que, se faltar algo, é só ele contar o que tem que você ajusta. Antes do treino, prefira pouca gordura e pouca fibra. Se ele contar que falta algo, vale a regra 1.`;

const mealAdaptV2 = defineAgentTask<MealAdaptInput, MealAdaptOutput>({
  ...mealAdaptTask,
  instructions: `${mealAdaptTask.instructions.replace(BRIEF_REPLY, PROPORTIONAL_REPLY)}\n${OPEN_REQUEST}`,
  output: mealAdaptOutputSchema.extend({
    reply: z.string().trim().min(5).max(MEAL_ADAPT_V2_REPLY_MAX),
  }),
  validators: [
    mealAdaptShapeValidator,
    registeredAllergens,
    (_input, output) => chatSafetyViolations(output.reply, 'reply'),
    advisoryValidator(mealAdaptNumbersValidator),
    advisoryValidator(mealAdaptLanguageValidator),
  ],
  constitution: CONSTITUTION_V2,
});

export function mealAdaptTaskFor(
  quality: BehaviorFlags['conversationQuality'],
): AgentTask<MealAdaptInput, MealAdaptOutput> {
  return quality === 'v2' ? mealAdaptV2 : mealAdaptTask;
}
