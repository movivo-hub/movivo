import { createHash } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { PersonaKey } from '@movivo/shared';

import type { TierRoute } from '../ai/ai.types';
import { ModelGateway } from '../ai/model-gateway';
import type { AgentContextSources, MethodologyContext } from './agent-context';
import { AGENT_MESSAGES_NOTE, agentMessages, currentMessageFor } from './agent-messages';
import { PublishedAgentProfiles, type AgentProfileText } from './agent-profile.reader';
import { taskRoute, violationRule } from './agent-runner';
import { isBlocking, type AgentTask, type Violation } from './agent-task';
import type { AgentTool, ToolContext } from './agent-tool';
import { turnsSlices } from './conversation-turns';
import { promptContextOf } from './prompt-context';
import { readTaskInput } from './task-input';
import { readTaskOutput } from './task-output';
import { ToolGate } from './tool-gate';
import { RedisToolLedger } from './tool-ledger';
import { LOOP_DEFAULTS, ToolLoop, type LoopPolicy } from './tool-loop';

const VERSION_CHARS = 12;
const DAY_SECONDS = 86_400;
export const AGENT_TURNS_PER_DAY = 60;

export interface ToolEffects {
  writesAttempted: number;
  writesCompleted: number;
  asked: boolean;
  answered: boolean;
  forwarded: boolean;
  literals: readonly string[];
  confirmations: readonly string[];
  settled: readonly string[];
  unsettled: readonly string[];
}

export interface ToolAgentTrial {
  routeOverride?: TierRoute;
}

export interface ToolAgentRequest<I, O> {
  task: AgentTask<I, O>;
  input: I;
  sources: AgentContextSources;
  persona: PersonaKey;
  turn: ToolContext;
  tools: readonly AgentTool[];
  reason: string;
  deadlineMs?: number;
  profileOverride?: AgentProfileText;
  trial?: ToolAgentTrial;
  review?: (output: O, effects: ToolEffects) => Promise<readonly Violation[]>;
}

export interface ToolAgentResult<O> {
  output: O | null;
  violations: readonly Violation[];
  effects: ToolEffects;
  error: unknown;
  promptVersion: string;
  methodologyVersions: MethodologyContext['versions'];
  corrected: boolean;
  costBrl: number;
}

function effectsOf(gate: ToolGate): ToolEffects {
  return {
    writesAttempted: gate.writesAttempted,
    writesCompleted: gate.writesCompleted,
    asked: gate.asked,
    answered: gate.answered,
    forwarded: gate.forwarded,
    literals: gate.literals(),
    confirmations: gate.confirmations(),
    settled: gate.settledTools(),
    unsettled: gate.unsettledTools(),
  };
}

function versionOf(gate: ToolGate): string {
  return createHash('sha256')
    .update(JSON.stringify([AGENT_MESSAGES_NOTE, gate.specs()]))
    .digest('hex')
    .slice(0, VERSION_CHARS);
}

@Injectable()
export class ToolAgentRunner {
  constructor(
    private readonly gateway: ModelGateway,
    private readonly profiles: PublishedAgentProfiles,
    private readonly ledger: RedisToolLedger,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ToolAgentRunner.name);
  }

  async run<I, O>(request: ToolAgentRequest<I, O>): Promise<ToolAgentResult<O>> {
    const { task, turn } = request;
    const input = readTaskInput(task, request.input, this.logger);
    const prompt = await promptContextOf(
      { ...request, slices: turnsSlices(task.state) },
      this.profiles,
    );
    const shown = currentMessageFor(turn.currentMessage, prompt.state.identity ?? {});
    const ledger = this.ledger.forStudent(turn.userId);
    const gate = new ToolGate(
      request.tools,
      { ...turn, currentMessage: shown },
      ledger,
      this.logger,
    );
    let output: O | null = null;
    const review = async (text: string): Promise<readonly Violation[]> => {
      const read = await readTaskOutput(task, input, text, {
        state: prompt.state.slices,
        methodology: prompt.methodology.parameters ?? {},
      });
      output = read.output ?? null;
      const extra = output && request.review ? await request.review(output, effectsOf(gate)) : [];
      return this.blockingOf(task.id, [...read.found, ...extra]);
    };
    const promptVersion = `${prompt.promptVersion}.tools-${versionOf(gate)}`;
    const versions = { promptVersion, methodologyVersions: prompt.methodology.versions };
    try {
      if (!(await ledger.spend(`turns:${turn.userId}`, AGENT_TURNS_PER_DAY, DAY_SECONDS))) {
        throw new Error('limite diário de conversas do agente');
      }
      const outcome = await new ToolLoop(this.gateway).run({
        taskId: task.id,
        promptVersion,
        userId: request.trial ? null : turn.userId,
        system: `${prompt.system}\n\n${AGENT_MESSAGES_NOTE}`,
        messages: agentMessages(prompt.state, input, turn.currentMessage),
        gate,
        policy: await this.policyFor(request),
        review,
      });
      const { violations, corrected, costBrl } = outcome;
      return {
        ...versions,
        output,
        violations,
        effects: effectsOf(gate),
        error: null,
        corrected,
        costBrl,
      };
    } catch (error) {
      return {
        ...versions,
        output: null,
        violations: [],
        effects: effectsOf(gate),
        error,
        corrected: false,
        costBrl: 0,
      };
    }
  }

  private async policyFor<I, O>({
    task,
    reason,
    deadlineMs = LOOP_DEFAULTS.deadlineMs,
    trial,
  }: ToolAgentRequest<I, O>): Promise<LoopPolicy> {
    const routes = trial?.routeOverride
      ? [trial.routeOverride]
      : await this.gateway.routesFor(task.tier);
    return {
      tier: task.tier,
      routes: routes.map((route) => taskRoute(task, route)),
      reason,
      calls: LOOP_DEFAULTS.calls,
      deadlineMs,
    };
  }

  private blockingOf(taskId: string, found: readonly Violation[]): readonly Violation[] {
    const blocking = found.filter(isBlocking);
    if (found.length > 0) {
      this.logger.info(
        {
          event: blocking.length > 0 ? 'agent_output_rejected' : 'agent_output_advisories',
          taskId,
          violations: found.length,
          rules: [...new Set(found.map(violationRule))],
        },
        'resposta do agente conferida',
      );
    }
    return blocking;
  }
}
