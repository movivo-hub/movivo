import { randomUUID } from 'node:crypto';

import { Inject, Injectable, Optional } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import type { PersonaKey } from '@movivo/shared';

import {
  type GatewayMessage,
  type GatewayRequest,
  type MessagePart,
  type ModelVendor,
  type ReasoningEffort,
  type TierRoute,
  TierUnavailableError,
} from '../ai/ai.types';
import { ModelGateway } from '../ai/model-gateway';
import { scrubStructured } from '../ai/pii-scrubber';
import { BehaviorFlagsReader } from '../behavior-flags/behavior-flags.reader';
import { forCorrection, withReasoning } from '../ai/reasoning';
import { willReason } from '../ai/reasoning-params';
import type { AgentContextSources, MethodologyContext, StateContext } from './agent-context';
import { PublishedAgentProfiles, type AgentProfileText } from './agent-profile.reader';
import { isBlocking, type AgentTask, type Violation } from './agent-task';
import { TURNS_NOTE, TURNS_PROMPT_SUFFIX, turnsMessages, turnsSlices } from './conversation-turns';
import { promptContextOf } from './prompt-context';
import { readTaskInput } from './task-input';
import { readTaskOutput } from './task-output';

export interface AgentRunOptions {
  userId: string | null;
  sources: AgentContextSources;
  routeOverride?: TierRoute;
  pinnedModel?: PinnedModel;
  images?: readonly Extract<MessagePart, { type: 'image' | 'document' }>[];
  profileOverride?: AgentProfileText;
  persona?: PersonaKey;
  routeReason?: string;
}

export interface AgentRunResult<O> {
  output: O;
  modelRunIds: string[];
  correctionRounds: number;
  stateVersion: number;
  methodologyVersions: MethodologyContext['versions'];
  costBrl: number;
  promptVersion: string;
  advisories?: Violation[];
}

export interface PinnedModel {
  vendor: ModelVendor;
  model: string;
  reasoningEffort?: ReasoningEffort;
  maxOutputTokens?: number;
  timeoutMs?: number;
}

type Routing = Pick<GatewayRequest, 'routeOverride' | 'routeOverrides'>;

export function taskRoute<I, O>(task: AgentTask<I, O>, route: TierRoute): TierRoute {
  return task.reasoningEffort
    ? withReasoning(route, task.reasoningEffort, task.reasoningLimits)
    : route;
}

function correctionRouting<I, O>(task: AgentTask<I, O>, routing: Routing): Routing {
  if (!task.reasoningLimits?.capsTimeout) return routing;
  const { routeOverride, routeOverrides } = routing;
  return {
    ...(routeOverride ? { routeOverride: forCorrection(routeOverride) } : {}),
    ...(routeOverrides ? { routeOverrides: routeOverrides.map(forCorrection) } : {}),
  };
}

export class AgentTaskError extends Error {
  constructor(
    readonly taskId: string,
    readonly violations: Violation[],
    readonly modelRunIds: string[],
    readonly rejectedOutput: string | null = null,
  ) {
    super(`${taskId}: saída inválida após as rodadas de correção`);
    this.name = 'AgentTaskError';
  }
}

function dataMessage(
  state: StateContext,
  input: unknown,
  images: AgentRunOptions['images'],
): GatewayMessage {
  const data = scrubStructured(
    { ...(state.now ? { agora: state.now } : {}), estadoDoAluno: state.slices, entrada: input },
    state.identity ?? {},
  );
  const dataText = `<dados>\n${JSON.stringify(data)}\n</dados>`;
  return {
    role: 'user',
    content: images?.length ? [{ type: 'text', text: dataText }, ...images] : dataText,
  };
}

export function violationRule(violation: Violation): string {
  const path = violation.path.replace(/\.\d+(?=\.|$)/g, '.*');
  const message = violation.message
    .replace(/"[^"]*"/g, '"…"')
    .replace(/\d+(?:[.,]\d+)?/g, '#')
    .slice(0, 140);
  return `${path}: ${message}`;
}

const DRAFT_PROMPT_SUFFIX = 'draft';
const DRAFT_TO_JSON =
  'Agora converta o rascunho acima para o JSON do schema, completo. Mantenha as decisões, os ids e os números do rascunho. Se alguma regra ou alguma correção pedida depois contrariar o rascunho, a regra e a correção valem mais. Os textos para o aluno você escreve agora, seguindo as regras de texto da tarefa. Responda SOMENTE com o JSON.';

function routingsInOrder(routes: readonly TierRoute[]): Routing[] {
  const routings: Routing[] = [];
  for (const route of routes) {
    const reasoning = routings.at(-1)?.routeOverrides;
    if (!willReason(route)) routings.push({ routeOverride: route });
    else if (reasoning) reasoning.push(route);
    else routings.push({ routeOverrides: [route] });
  }
  return routings;
}

const JSON_CORRECTION = 'Corrija TODOS e devolva o JSON completo outra vez, seguindo o schema.';
const TEXT_CORRECTION = 'Corrija TODOS e escreva a resposta completa outra vez, no formato pedido.';

function correctionMessage(violations: Violation[], text: boolean): string {
  const list = violations.map((v) => `- ${v.path}: ${v.message}`).join('\n');
  return `Sua resposta anterior tem problemas que impedem o uso:\n${list}\n\n${text ? TEXT_CORRECTION : JSON_CORRECTION}`;
}

async function firstAvailable<T>(
  routings: readonly Routing[],
  attempt: (routing: Routing) => Promise<T | null>,
): Promise<{ routing: Routing; result: T | null }> {
  let unavailable: unknown;
  for (const routing of routings) {
    try {
      return { routing, result: await attempt(routing) };
    } catch (error) {
      if (!(error instanceof TierUnavailableError)) throw error;
      unavailable = error;
    }
  }
  throw unavailable;
}

@Injectable()
export class AgentRunner {
  constructor(
    private readonly gateway: ModelGateway,
    @Optional()
    @Inject(PublishedAgentProfiles)
    private readonly profiles: PublishedAgentProfiles | null = null,
    @Optional() @Inject(PinoLogger) private readonly logger: PinoLogger | null = null,
    @Optional()
    @Inject(BehaviorFlagsReader)
    private readonly flags: BehaviorFlagsReader | null = null,
  ) {
    this.logger?.setContext(AgentRunner.name);
  }

  async run<I, O>(
    requested: AgentTask<I, O>,
    rawInput: I,
    options: AgentRunOptions,
  ): Promise<AgentRunResult<O>> {
    const task = await this.variantOf(requested);
    const turns = await this.usesTurns(task);
    const input = readTaskInput(task, rawInput, this.logger);
    const { state, methodology, draftSystem, ...prompt } = await promptContextOf(
      { ...options, task, slices: turns ? turnsSlices(task.state) : task.state },
      this.profiles,
    );
    const promptVersion = turns
      ? `${prompt.promptVersion}.${TURNS_PROMPT_SUFFIX}`
      : prompt.promptVersion;
    const system = turns ? `${prompt.system}\n\n${TURNS_NOTE}` : prompt.system;
    const messages = turns
      ? turnsMessages(state, input, options.images)
      : [dataMessage(state, input, options.images)];

    const executionId = randomUUID();
    const modelRunIds: string[] = [];
    let costBrl = 0;
    let violations: Violation[] = [];
    let rejectedOutput: string | null = null;

    const drafting = draftSystem !== null && (await this.draftsFirst());
    const draftOf = async (routing: Routing): Promise<string | null> => {
      const route = routing.routeOverride;
      if (!drafting || !route || willReason(route)) return null;
      const draft = await this.gateway.complete({
        tier: task.tier,
        taskId: task.id,
        promptVersion: `${promptVersion}.${DRAFT_PROMPT_SUFFIX}`,
        userId: options.userId,
        system: draftSystem,
        messages,
        json: false,
        executionId,
        routeReason: 'rascunho',
        ...routing,
      });
      if (draft.modelRunId) modelRunIds.push(draft.modelRunId);
      costBrl += draft.costBrl;
      return draft.truncated ? null : draft.text.trim() || null;
    };

    const attempt = async (routing: Routing): Promise<AgentRunResult<O> | null> => {
      const draft = await draftOf(routing);
      const conversation: GatewayMessage[] = draft
        ? [
            ...messages,
            { role: 'assistant', content: draft },
            { role: 'user', content: DRAFT_TO_JSON },
          ]
        : [...messages];
      const attemptVersion = draft ? `${promptVersion}.${DRAFT_PROMPT_SUFFIX}` : promptVersion;
      const routeReason = draft ? 'formato' : options.routeReason;
      let previous: string | null = null;
      for (let round = 0; round <= task.maxCorrectionRounds; round += 1) {
        const result = await this.gateway.complete({
          tier: task.tier,
          taskId: task.id,
          promptVersion: attemptVersion,
          userId: options.userId,
          system,
          messages: conversation,
          json: !task.textOutput,
          executionId,
          ...(routeReason ? { routeReason } : {}),
          ...(round > 0 ? { correction: true, ...correctionRouting(task, routing) } : routing),
        });
        if (result.modelRunId) modelRunIds.push(result.modelRunId);
        costBrl += result.costBrl;

        const { output, found } = await readTaskOutput(task, input, result.text, {
          state: state.slices,
          methodology: methodology.parameters ?? {},
        });
        violations = found.filter(isBlocking);
        const advisories = found.filter((violation) => !isBlocking(violation));
        if (violations.length > 0) {
          rejectedOutput = result.text;
          this.logger?.info(
            {
              event: 'agent_output_rejected',
              taskId: task.id,
              round,
              vendor: result.vendor,
              model: result.model,
              latencyMs: result.latencyMs,
              violations: violations.length,
              rules: [...new Set(violations.map(violationRule))].slice(0, 12),
            },
            'saída do agente reprovada pelos validadores',
          );
        }
        if (violations.length === 0 && output !== undefined) {
          if (advisories.length > 0) {
            this.logger?.info(
              {
                event: 'agent_output_advisories',
                taskId: task.id,
                round,
                advisories: advisories.length,
                rules: [...new Set(advisories.map(violationRule))].slice(0, 12),
              },
              'saída do agente aceita com desvios da metodologia',
            );
          }
          return {
            output,
            modelRunIds,
            correctionRounds: round,
            stateVersion: state.version,
            methodologyVersions: methodology.versions,
            costBrl,
            promptVersion: attemptVersion,
            advisories,
          };
        }
        if (result.text === previous) return null;
        previous = result.text;
        conversation.push({ role: 'assistant', content: result.text });
        conversation.push({
          role: 'user',
          content: correctionMessage(violations, Boolean(task.textOutput)),
        });
      }
      return null;
    };

    const fixedRoute =
      options.routeOverride ??
      (options.pinnedModel ? await this.pinnedRoute(task.tier, options.pinnedModel) : undefined);
    const primary: Routing[] = fixedRoute
      ? [{ routeOverride: fixedRoute }]
      : await this.primaryRouting(task, drafting);
    const answered = await firstAvailable(primary, attempt);
    if (answered.result) return answered.result;
    if (!fixedRoute) {
      const routes = await this.gateway.routesFor(task.tier);
      const failed = answered.routing.routeOverride;
      const fallbacks = routes
        .slice(1)
        .filter((route) => route.vendor !== routes[0]?.vendor)
        .filter((route) => route.vendor !== failed?.vendor || route.model !== failed.model);
      for (const fallback of fallbacks) {
        const next = await attempt({ routeOverride: taskRoute(task, fallback) }).catch(() => null);
        if (next) return next;
      }
    }
    throw new AgentTaskError(task.id, violations, modelRunIds, rejectedOutput);
  }

  private async usesTurns<I, O>(task: AgentTask<I, O>): Promise<boolean> {
    if (task.conversationMode !== 'turns' || !task.state.includes('conversation') || !this.flags) {
      return false;
    }
    return (await this.flags.current()).conversationContext === 'turns';
  }

  private async variantOf<I, O>(task: AgentTask<I, O>): Promise<AgentTask<I, O>> {
    if (!task.conversationV2 || !this.flags) return task;
    const { conversationQuality } = await this.flags.current();
    return conversationQuality === 'v2' ? task.conversationV2 : task;
  }

  private async draftsFirst(): Promise<boolean> {
    return (await this.flags?.current())?.conversationEngine === 'agent';
  }

  private async primaryRouting<I, O>(task: AgentTask<I, O>, drafting: boolean): Promise<Routing[]> {
    if (!task.reasoningEffort) return [{}];
    const routes = (await this.gateway.routesFor(task.tier)).map((route) => taskRoute(task, route));
    return drafting && routes.length > 0 ? routingsInOrder(routes) : [{ routeOverrides: routes }];
  }

  private async pinnedRoute(
    tier: AgentTask<unknown, unknown>['tier'],
    pinned: PinnedModel,
  ): Promise<TierRoute> {
    for (const candidate of [tier, 'REASONING'] as const) {
      const route = (await this.gateway.routesFor(candidate)).find(
        (r) => r.vendor === pinned.vendor && r.model === pinned.model,
      );
      if (route) {
        return {
          ...route,
          ...(pinned.reasoningEffort ? { reasoningEffort: pinned.reasoningEffort } : {}),
          ...(pinned.maxOutputTokens ? { maxOutputTokens: pinned.maxOutputTokens } : {}),
          ...(pinned.timeoutMs ? { timeoutMs: pinned.timeoutMs } : {}),
        };
      }
    }
    throw new Error(
      `modelo fixado ${pinned.vendor}/${pinned.model} não está habilitado no tier ${tier} nem no REASONING`,
    );
  }
}
