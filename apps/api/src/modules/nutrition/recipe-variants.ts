import type { BehaviorFlags } from '@movivo/shared';

import { advisoryValidator, defineAgentTask, type AgentTask } from '../../core/agents/agent-task';
import { CONSTITUTION_V2 } from '../../core/agents/constitution';
import { chatSafetyViolations } from '../planning/tasks/speech-safety';
import {
  recipeSafetyValidators,
  recipeStyleValidators,
  recipeTask,
  recipeTexts,
  type RecipeInput,
  type RecipeOutput,
} from './recipe-task';

const recipeV2 = defineAgentTask<RecipeInput, RecipeOutput>({
  ...recipeTask,
  validators: [
    ...recipeSafetyValidators,
    (_input, output) =>
      recipeTexts(output).flatMap(({ path, text }) => chatSafetyViolations(text, path)),
    ...recipeStyleValidators.map(advisoryValidator),
  ],
  constitution: CONSTITUTION_V2,
});

export function recipeTaskFor(
  quality: BehaviorFlags['conversationQuality'],
): AgentTask<RecipeInput, RecipeOutput> {
  return quality === 'v2' ? recipeV2 : recipeTask;
}
