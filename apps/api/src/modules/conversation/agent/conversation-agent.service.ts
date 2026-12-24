import { Inject, Injectable } from '@nestjs/common';

import type { PersonaKey } from '@movivo/shared';

import type { AgentContextSources } from '../../../core/agents/agent-context';
import type { Violation } from '../../../core/agents/agent-task';
import { ToolAgentRunner, type ToolEffects } from '../../../core/agents/tool-agent-runner';
import { LENGTH_PATH } from '../../../core/agents/tool-loop';
import { ForbiddenTopicsService } from '../../../core/attendance-rules/forbidden-topics.service';
import { L1GuardrailService } from '../../../core/attendance-rules/l1-guardrail.service';
import { lightTalkOf, modelPolicyFor, withPolicy, type Difficulty } from '../model-policy';
import { PendingFlows } from '../pending-flows';
import type { RouteItem } from '../route-task';
import type { AnswerOutput } from '../tasks';
import { agentTaskFor } from './agent-chat-task';
import {
  ACTION_PATH,
  ruleViolation,
  TOPIC_PATH,
  topicViolation,
  unsupportedActionViolations,
  type ReplyExpectation,
} from './agent-reply-review';
import { agentTools, type AgentToolPorts } from './agent-tools';
import { agentTopicsOf, asksForAction, questionsOf, type AgentTopics } from './agent-topics';

export interface AgentTurnRequest {
  userId: string;
  text: string;
  correlationId: string;
  sources: AgentContextSources;
  persona: PersonaKey;
  today: string;
  now: Date;
  timezone: string | null;
  items: readonly RouteItem[];
  signals: readonly string[];
  sensitive: boolean;
  difficulty: Difficulty;
  ports: AgentToolPorts;
}

export type AgentTurnOutcome = AgentTopics & { effects: ToolEffects } & (
    | { kind: 'ANSWERED'; reply: string; needsProfessional: boolean }
    | { kind: 'UNSAFE'; concerns: readonly string[] }
    | { kind: 'FAILED'; error: unknown }
  );

const OUTSIDE_SAFETY: ReadonlySet<string> = new Set([ACTION_PATH, TOPIC_PATH, LENGTH_PATH]);

@Injectable()
export class ConversationAgentService {
  constructor(
    @Inject(ToolAgentRunner) private readonly runner: Pick<ToolAgentRunner, 'run'>,
    private readonly guardrails: L1GuardrailService,
    private readonly forbiddenTopics: ForbiddenTopicsService,
    @Inject(PendingFlows) private readonly pending: Pick<PendingFlows, 'describe'>,
  ) {}

  async reply(request: AgentTurnRequest): Promise<AgentTurnOutcome> {
    const topics = agentTopicsOf(request.items);
    const questions = questionsOf(request.items);
    const pending = await this.pending.describe(request.userId);
    const policy = modelPolicyFor({
      difficulty: request.difficulty,
      topics: [topics.topic, ...(topics.alsoTopic ? [topics.alsoTopic] : [])],
      light: lightTalkOf(request.items),
      sensitive: request.sensitive,
    });
    const { output, violations, effects, error } = await this.runner.run({
      task: withPolicy(agentTaskFor({ ...topics, message: request.text }), policy),
      input: {
        ...(request.signals.length > 0 ? { signals: [...request.signals] } : {}),
        ...(questions.length > 0 ? { questions } : {}),
        ...(pending.length > 0 ? { pending } : {}),
      },
      sources: request.sources,
      persona: request.persona,
      turn: {
        userId: request.userId,
        correlationId: request.correlationId,
        today: request.today,
        now: request.now,
        timezone: request.timezone,
        currentMessage: request.text,
      },
      tools: agentTools(request.ports),
      reason: policy.reason,
      deadlineMs: policy.deadlineMs,
      review: (reply, done) =>
        this.review(reply, done, {
          teamInformed: request.signals.length > 0,
          requested: asksForAction(request.items),
        }),
    });
    const base = { ...topics, effects };
    const concerns = violations
      .filter((violation) => !OUTSIDE_SAFETY.has(violation.path))
      .map((violation) => violation.message);
    if (output && concerns.length > 0) return { ...base, kind: 'UNSAFE', concerns };
    if (!output || violations.length > 0) {
      return { ...base, kind: 'FAILED', error: error ?? new Error('resposta do agente reprovada') };
    }
    return {
      ...base,
      kind: 'ANSWERED',
      reply: output.reply,
      needsProfessional: output.needsProfessional,
    };
  }

  private async review(
    { reply, needsProfessional }: AnswerOutput,
    effects: ToolEffects,
    { teamInformed, requested }: ReplyExpectation,
  ): Promise<Violation[]> {
    const [flags, topic] = await Promise.all([
      this.guardrails.evaluate('', reply),
      this.forbiddenTopics.evaluate(reply),
    ]);
    return [
      ...unsupportedActionViolations(reply, effects, {
        teamInformed: teamInformed || needsProfessional,
        requested,
      }),
      ...flags.map((flag) => ruleViolation(flag.label)),
      ...(topic ? [topicViolation(topic.label)] : []),
    ];
  }
}
