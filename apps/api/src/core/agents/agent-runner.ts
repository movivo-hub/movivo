import { Inject, Injectable, Optional } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';
import { z } from 'zod';

import type { PersonaKey } from '@movivo/shared';

import type {
  GatewayMessage,
  GatewayRequest,
  MessagePart,
  ModelVendor,
  ReasoningEffort,
  TierRoute,
} from '../ai/ai.types';
import { ModelGateway } from '../ai/model-gateway';
import type { ScrubUser } from '../ai/pii-scrubber';
import { withReasoning } from '../ai/reasoning';
import type { AgentContextSources, MethodologyContext } from './agent-context';
import {
  PublishedAgentProfiles,
  promptVersionWith,
  type AgentProfileText,
} from './agent-profile.reader';
import { isBlocking, type AgentTask, type Violation } from './agent-task';
import { CONSTITUTION } from './constitution';
import { fitLongTexts } from './fit-texts';

export interface AgentRunOptions {
  userId: string | null;
  scrubUser?: ScrubUser;
  sources: AgentContextSources;
  routeOverride?: TierRoute;
  pinnedModel?: PinnedModel;
  images?: readonly Extract<MessagePart, { type: 'image' | 'document' }>[];
  profileOverride?: AgentProfileText;
  persona?: PersonaKey;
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

function taskRoute<I, O>(task: AgentTask<I, O>, route: TierRoute): TierRoute {
  return task.reasoningEffort ? withReasoning(route, task.reasoningEffort) : route;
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

export function extractJson(text: string): unknown {
  const trimmed = text.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/.exec(trimmed);
  const body = fenced?.[1] ?? trimmed;
  const start = body.search(/[[{]/);
  if (start < 0) throw new SyntaxError('resposta sem JSON');
  return JSON.parse(body.slice(start));
}

const jsonSchemas = new WeakMap<object, Parameters<typeof fitLongTexts>[1]>();

function parseOutput<I, O>(task: AgentTask<I, O>, text: string): unknown {
  let schema = jsonSchemas.get(task);
  if (!schema) {
    schema = z.toJSONSchema(task.output, { unrepresentable: 'any' }) as Parameters<
      typeof fitLongTexts
    >[1];
    jsonSchemas.set(task, schema);
  }
  return fitLongTexts(extractJson(text), schema);
}

function zodViolations(error: z.ZodError): Violation[] {
  return error.issues.map((issue) => ({
    path: issue.path.join('.') || '(raiz)',
    message: issue.message,
  }));
}

export function composeSystem(
  task: AgentTask<unknown, unknown>,
  methodology: string,
  profile: string | null = null,
  persona: string | null = null,
): string {
  const schema = JSON.stringify(z.toJSONSchema(task.output, { unrepresentable: 'any' }));
  return [
    CONSTITUTION,
    profile ? `# Ficha do agente\n${profile}` : '',
    persona ? `# Persona (quem fala com o aluno)\n${persona}` : '',
    `# Seu papel\n${task.role}`,
    `# Tarefa\n${task.instructions}`,
    methodology ? `# Metodologia MOVIVO (publicada)\n${methodology}` : '',
    `# Schema da resposta (JSON Schema)\n${schema}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function violationRule(violation: Violation): string {
  const path = violation.path.replace(/\.\d+(?=\.|$)/g, '.*');
  const message = violation.message
    .replace(/"[^"]*"/g, '"…"')
    .replace(/\d+(?:[.,]\d+)?/g, '#')
    .slice(0, 140);
  return `${path}: ${message}`;
}

function correctionMessage(violations: Violation[]): string {
  const list = violations.map((v) => `- ${v.path}: ${v.message}`).join('\n');
  return `Sua resposta anterior tem problemas que impedem o uso:\n${list}\n\nCorrija TODOS e devolva o JSON completo outra vez, seguindo o schema.`;
}

@Injectable()
export class AgentRunner {
  constructor(
    private readonly gateway: ModelGateway,
    @Optional()
    @Inject(PublishedAgentProfiles)
    private readonly profiles: PublishedAgentProfiles | null = null,
    @Optional() @Inject(PinoLogger) private readonly logger: PinoLogger | null = null,
  ) {
    this.logger?.setContext(AgentRunner.name);
  }

  async run<I, O>(
    task: AgentTask<I, O>,
    rawInput: I,
    options: AgentRunOptions,
  ): Promise<AgentRunResult<O>> {
    const input = task.input.parse(rawInput);
    const [methodology, state, profile, persona] = await Promise.all([
      options.sources.methodology(task.methodology),
      options.sources.state(task.state),
      options.profileOverride ?? this.profiles?.forTask(task.id) ?? null,
      options.persona ? (this.profiles?.persona(options.persona) ?? null) : null,
    ]);
    const promptVersion = promptVersionWith(task.promptVersion, profile, persona);
    const system = composeSystem(
      task as AgentTask<unknown, unknown>,
      methodology.text,
      profile?.content ?? null,
      persona?.content ?? null,
    );
    const dataText = `<dados>\n${JSON.stringify({ estadoDoAluno: state.slices, entrada: input })}\n</dados>`;
    const messages: GatewayMessage[] = [
      {
        role: 'user',
        content: options.images?.length
          ? [{ type: 'text', text: dataText }, ...options.images]
          : dataText,
      },
    ];

    const modelRunIds: string[] = [];
    let costBrl = 0;
    let violations: Violation[] = [];
    let rejectedOutput: string | null = null;

    const attempt = async (routing: Routing): Promise<AgentRunResult<O> | null> => {
      const conversation = [...messages];
      let previous: string | null = null;
      for (let round = 0; round <= task.maxCorrectionRounds; round += 1) {
        const result = await this.gateway.complete({
          tier: task.tier,
          taskId: task.id,
          promptVersion,
          userId: options.userId,
          scrubUser: options.scrubUser,
          system,
          messages: conversation,
          json: true,
          ...routing,
        });
        modelRunIds.push(result.modelRunId);
        costBrl += result.costBrl;

        const { output, found } = await this.validate(
          task,
          input,
          result.text,
          state.slices,
          methodology.parameters ?? {},
        );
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
            promptVersion,
            advisories,
          };
        }
        if (result.text === previous) return null;
        previous = result.text;
        conversation.push({ role: 'assistant', content: result.text });
        conversation.push({ role: 'user', content: correctionMessage(violations) });
      }
      return null;
    };

    const fixedRoute =
      options.routeOverride ??
      (options.pinnedModel ? await this.pinnedRoute(task.tier, options.pinnedModel) : undefined);
    const first = await attempt(
      fixedRoute ? { routeOverride: fixedRoute } : await this.primaryRouting(task),
    );
    if (first) return first;
    if (!fixedRoute) {
      const routes = await this.gateway.routesFor(task.tier);
      const primary = routes[0]?.vendor;
      for (const fallback of routes.slice(1).filter((route) => route.vendor !== primary)) {
        const next = await attempt({ routeOverride: taskRoute(task, fallback) }).catch(() => null);
        if (next) return next;
      }
    }
    throw new AgentTaskError(task.id, violations, modelRunIds, rejectedOutput);
  }

  private async primaryRouting<I, O>(task: AgentTask<I, O>): Promise<Routing> {
    if (!task.reasoningEffort) return {};
    const routes = await this.gateway.routesFor(task.tier);
    return { routeOverrides: routes.map((route) => taskRoute(task, route)) };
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

  private async validate<I, O>(
    task: AgentTask<I, O>,
    input: I,
    text: string,
    state: Record<string, unknown>,
    methodology: NonNullable<MethodologyContext['parameters']>,
  ): Promise<{ output?: O; found: Violation[] }> {
    let raw: unknown;
    try {
      raw = parseOutput(task, text);
    } catch {
      return { found: [{ path: '(raiz)', message: 'a resposta não é um JSON válido' }] };
    }
    const parsed = task.output.safeParse(raw);
    if (!parsed.success) return { found: zodViolations(parsed.error) };
    const context = { state, methodology };
    const output = task.repair ? task.repair(input, parsed.data, context) : parsed.data;
    const found: Violation[] = [];
    for (const validator of task.validators) {
      found.push(...(await validator(input, output, context)));
    }
    return { output, found };
  }
}
