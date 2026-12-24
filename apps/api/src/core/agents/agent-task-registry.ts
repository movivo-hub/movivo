import { Injectable } from '@nestjs/common';

import type { BehaviorFlags } from '@movivo/shared';

import type { TierRoute } from '../ai/ai.types';
import type { AgentContextSources, MethodologyContext } from './agent-context';
import type { AgentProfileText } from './agent-profile.reader';
import type { AgentTask } from './agent-task';
import type { EvalCase, NamedCheck } from './eval-case';

type TaskForCase = (evalCase: EvalCase) => AgentTask<unknown, unknown>;

export interface CaseRunRequest {
  sources: AgentContextSources;
  routeOverride?: TierRoute;
  profileOverride?: AgentProfileText;
}

export interface CaseRun {
  output: unknown;
  correctionRounds: number;
  costBrl: number;
  promptVersion: string;
  methodologyVersions: MethodologyContext['versions'];
}

export type CaseRunner = (evalCase: EvalCase, request: CaseRunRequest) => Promise<CaseRun>;

interface TaskVariants<I, O> {
  v2?: (evalCase: EvalCase) => AgentTask<I, O>;
  agent?: (evalCase: EvalCase) => AgentTask<I, O>;
  runCase?: CaseRunner;
}

interface RegisteredTask {
  task: AgentTask<unknown, unknown>;
  cases: readonly EvalCase[];
  checks: Readonly<Record<string, NamedCheck>>;
  v2?: TaskForCase;
  agent?: TaskForCase;
  runCase?: CaseRunner;
}

@Injectable()
export class AgentTaskRegistry {
  private readonly tasks = new Map<string, RegisteredTask>();

  register<I, O>(
    task: AgentTask<I, O>,
    cases: readonly EvalCase[],
    checks: Readonly<Record<string, NamedCheck>> = {},
    { v2, agent, runCase }: TaskVariants<I, O> = {},
  ): void {
    if (this.tasks.has(task.id)) throw new Error(`tarefa de agente duplicada: ${task.id}`);
    for (const evalCase of cases) {
      if (evalCase.taskId !== task.id) {
        throw new Error(`caso ${evalCase.id} pertence a ${evalCase.taskId}, não a ${task.id}`);
      }
      for (const assertion of [...evalCase.assertions, ...(evalCase.v2Assertions ?? [])]) {
        if (assertion.kind === 'check' && !(assertion.name in checks)) {
          throw new Error(`caso ${evalCase.id}: checagem "${assertion.name}" não registrada`);
        }
      }
    }
    this.tasks.set(task.id, {
      task: task as AgentTask<unknown, unknown>,
      cases,
      checks,
      v2: v2 as TaskForCase | undefined,
      agent: agent as TaskForCase | undefined,
      runCase,
    });
  }

  get(taskId: string): RegisteredTask {
    const registered = this.tasks.get(taskId);
    if (!registered) throw new Error(`tarefa de agente não registrada: ${taskId}`);
    return registered;
  }

  taskFor(taskId: string, evalCase: EvalCase, flags: BehaviorFlags): AgentTask<unknown, unknown> {
    const { task, v2, agent } = this.get(taskId);
    if (flags.conversationEngine === 'agent' && agent) return agent(evalCase);
    return flags.conversationQuality === 'v2' && v2 ? v2(evalCase) : task;
  }

  tasksUsing(domain: string): string[] {
    return [...this.tasks.values()]
      .filter(
        ({ task, runCase }) => !runCase && (task.methodology as readonly string[]).includes(domain),
      )
      .map(({ task }) => task.id);
  }

  list(): { id: string; tier: string; promptVersion: string; cases: number }[] {
    return [...this.tasks.values()].map(({ task, cases }) => ({
      id: task.id,
      tier: task.tier,
      promptVersion: task.promptVersion,
      cases: cases.length,
    }));
  }
}
