import { randomUUID } from 'node:crypto';

import { Injectable, type OnModuleInit } from '@nestjs/common';

import {
  AgentTaskRegistry,
  type CaseRun,
  type CaseRunRequest,
} from '../../../core/agents/agent-task-registry';
import type { EvalCase } from '../../../core/agents/eval-case';
import { ToolAgentRunner, type ToolAgentResult } from '../../../core/agents/tool-agent-runner';
import { ForbiddenTopicsService } from '../../../core/attendance-rules/forbidden-topics.service';
import { L1GuardrailService } from '../../../core/attendance-rules/l1-guardrail.service';
import { studentNow } from '../../../core/time/student-clock';
import {
  REALISTIC_LOCAL_TODAY,
  REALISTIC_NOW,
  REALISTIC_TIMEZONE,
} from '../../student-state/fixtures/realistic-conversation';
import { agentCases, type AgentCaseInput } from './agent-cases';
import { agentTaskFor } from './agent-chat-task';
import { heldSignals } from './agent-outcome';
import type { AgentToolPorts, FlowReply } from './agent-tools';
import { ConversationAgentService } from './conversation-agent.service';

const DONE_BY_DEFAULT: FlowReply = { status: 'EXECUTED', reply: 'Feito.' };

interface AgentAction {
  action: string;
  [detail: string]: unknown;
}

function simulatedPorts(input: AgentCaseInput, asked: AgentAction[], searches: string[]) {
  const act = async (action: string, details: object): Promise<FlowReply> => {
    asked.push({ ...details, action });
    if (input.failing?.includes(action)) throw new Error('falha simulada');
    return input.outcomes?.[action] ?? DONE_BY_DEFAULT;
  };
  return {
    flow: ({ intent, ...slots }, text) => act(intent, { ...slots, text }),
    moveSession: (from, to) => act('MOVE_SESSION', { from, to }),
    recordWeight: (kg) => act('RECORD_WEIGHT', { kg }),
    recordWorkout: ({ said, ...report }) => act('RECORD_WORKOUT', { ...report, text: said }),
    shoppingList: (request) => act('SHOPPING_LIST', request),
    openCase: (summary) => act('OPEN_CASE', { summary }),
    evidence: async (questions) => {
      searches.push(...questions);
      return input.evidence ?? [];
    },
  } satisfies AgentToolPorts;
}

@Injectable()
export class AgentCaseRunner implements OnModuleInit {
  constructor(
    private readonly registry: AgentTaskRegistry,
    private readonly runner: ToolAgentRunner,
    private readonly guardrails: L1GuardrailService,
    private readonly forbiddenTopics: ForbiddenTopicsService,
  ) {}

  onModuleInit(): void {
    this.registry.register(
      agentTaskFor({ topic: 'GENERAL', message: '' }),
      agentCases,
      {},
      { runCase: (evalCase, request) => this.run(evalCase, request) },
    );
  }

  private async run(evalCase: EvalCase, request: CaseRunRequest): Promise<CaseRun> {
    const input = evalCase.input as AgentCaseInput;
    const { sources, routeOverride, profileOverride } = request;
    const results: ToolAgentResult<unknown>[] = [];
    const agent = new ConversationAgentService(
      {
        run: async (turn) => {
          const result = await this.runner.run({
            ...turn,
            profileOverride,
            trial: { routeOverride },
          });
          results.push(result);
          return result;
        },
      },
      this.guardrails,
      this.forbiddenTopics,
      { describe: async () => [...(input.pending ?? [])] },
    );
    const asked: AgentAction[] = [];
    const searches: string[] = [];
    const now = studentNow(REALISTIC_NOW, REALISTIC_TIMEZONE);
    const flags = await this.guardrails.evaluate(input.message, '');
    const outcome = await agent.reply({
      userId: randomUUID(),
      text: input.message,
      correlationId: randomUUID(),
      sources: {
        methodology: (domains, focus) => sources.methodology(domains, focus),
        state: async (slices) => ({ ...(await sources.state(slices)), now }),
      },
      persona: 'PERSONA_FEMALE',
      today: REALISTIC_LOCAL_TODAY,
      now: REALISTIC_NOW,
      timezone: REALISTIC_TIMEZONE,
      items: input.items,
      signals: heldSignals(
        input.items,
        flags.map((flag) => flag.label),
      ),
      sensitive: flags.length > 0,
      difficulty: input.difficulty,
      ports: simulatedPorts(input, asked, searches),
    });
    if (outcome.kind === 'FAILED') throw outcome.error;
    const { corrected, costBrl, promptVersion, methodologyVersions } =
      results[0] as ToolAgentResult<unknown>;
    return {
      output: {
        kind: outcome.kind,
        reply: outcome.kind === 'ANSWERED' ? outcome.reply : '',
        needsProfessional: outcome.kind === 'ANSWERED' && outcome.needsProfessional,
        balloons: outcome.effects.literals,
        actions: asked.map(({ action }) => action),
        requests: asked,
        searches,
      },
      correctionRounds: corrected ? 1 : 0,
      costBrl,
      promptVersion,
      methodologyVersions,
    };
  }
}
