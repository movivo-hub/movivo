import { z } from 'zod';

import type { PersonaKey } from '@movivo/shared';

import type { AgentContextSources, MethodologyContext, StateContext } from './agent-context';
import {
  promptVersionWith,
  type AgentProfileText,
  type PublishedAgentProfiles,
} from './agent-profile.reader';
import type { AgentTask, StateSlice } from './agent-task';
import { CONSTITUTION, JSON_FORMAT_RULE, TEXT_FORMAT_RULE } from './constitution';

export function composeSystem(
  task: AgentTask<unknown, unknown>,
  methodology: string,
  profile: string | null = null,
  persona: string | null = null,
  draft = false,
): string {
  const constitution = task.constitution ?? CONSTITUTION;
  const textFormat = draft ? task.draftFormat : task.textOutput?.format;
  const answerFormat = textFormat
    ? `# Formato da resposta\n${textFormat}`
    : `# Schema da resposta (JSON Schema)\n${JSON.stringify(z.toJSONSchema(task.output, { unrepresentable: 'any' }))}`;
  return [
    draft ? constitution.replace(JSON_FORMAT_RULE, TEXT_FORMAT_RULE) : constitution,
    profile ? `# Ficha do agente\n${profile}` : '',
    persona ? `# Persona (quem fala com o aluno)\n${persona}` : '',
    `# Seu papel\n${task.role}`,
    `# Tarefa\n${task.instructions}`,
    methodology ? `# Metodologia MOVIVO (publicada)\n${methodology}` : '',
    answerFormat,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export interface PromptContextRequest<I, O> {
  task: AgentTask<I, O>;
  slices: readonly StateSlice[];
  sources: AgentContextSources;
  persona?: PersonaKey;
  profileOverride?: AgentProfileText;
}

export interface PromptContext {
  system: string;
  draftSystem: string | null;
  promptVersion: string;
  state: StateContext;
  methodology: MethodologyContext;
}

export async function promptContextOf<I, O>(
  { task, slices, sources, ...options }: PromptContextRequest<I, O>,
  profiles: PublishedAgentProfiles | null,
): Promise<PromptContext> {
  const [methodology, state, profile, persona] = await Promise.all([
    task.methodologyFocus
      ? sources.methodology(task.methodology, task.methodologyFocus)
      : sources.methodology(task.methodology),
    sources.state(slices),
    options.profileOverride ?? profiles?.forTask(task.id) ?? null,
    options.persona ? (profiles?.persona(options.persona) ?? null) : null,
  ]);
  const compose = (draft: boolean) =>
    composeSystem(
      task as AgentTask<unknown, unknown>,
      methodology.text,
      profile?.content ?? null,
      persona?.content ?? null,
      draft,
    );
  return {
    system: compose(false),
    draftSystem: task.draftFormat ? compose(true) : null,
    promptVersion: promptVersionWith(task.promptVersion, profile, persona),
    state,
    methodology,
  };
}
