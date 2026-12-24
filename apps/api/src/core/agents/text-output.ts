import { splitWhatsappBubbles, WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';

import type { ReasoningEffort } from '../ai/ai.types';
import { defineAgentTask, type AgentTask, type TextOutput, type Validator } from './agent-task';
import { CONSTITUTION_V2_TEXT } from './constitution';

export const BUBBLE_SEPARATOR_LINE = WHATSAPP_BUBBLE_SEPARATOR.trim();

export function bubblesOf(text: string): string[] {
  return splitWhatsappBubbles(text.trim()).map((message) => message.trim());
}

export const BUBBLES_TEXT_OUTPUT: TextOutput = {
  format: `Escreva só as mensagens para o aluno, em texto corrido, sem JSON e sem nomes de campo. Cada mensagem que as instruções chamam de "messages" vem separada da seguinte por uma linha só com "${BUBBLE_SEPARATOR_LINE}".`,
  decode: (text) => ({ messages: bubblesOf(text) }),
};

export function spokenAsText<I, O>(
  task: AgentTask<I, O>,
  textOutput: TextOutput = BUBBLES_TEXT_OUTPUT,
  validators: readonly Validator<I, O>[] = task.validators,
): AgentTask<I, O> {
  return defineAgentTask<I, O>({
    ...task,
    textOutput,
    validators,
    constitution: CONSTITUTION_V2_TEXT,
  });
}

export function withConversationV2<I, O>(
  task: AgentTask<I, O>,
  derive: (legacy: AgentTask<I, O>) => AgentTask<I, O> = spokenAsText,
): AgentTask<I, O> {
  return { ...task, conversationV2: derive(task) };
}

export function reasoningInV2<I, O>(
  task: AgentTask<I, O>,
  effort: ReasoningEffort,
): AgentTask<I, O> {
  return withConversationV2(task, (legacy) =>
    defineAgentTask<I, O>({ ...legacy, reasoningEffort: effort }),
  );
}
