import { randomUUID } from 'node:crypto';

import type {
  GatewayMessage,
  GatewayRequest,
  GatewayResult,
  LoopTrace,
  ModelTier,
  TierRoute,
  ToolCall,
  ToolSpec,
} from '../ai/ai.types';
import { forCorrection } from '../ai/reasoning';
import { hasToolMarkup } from '../ai/tool-wire';
import type { Violation } from './agent-task';
import type { ToolGate } from './tool-gate';

export const LENGTH_PATH = 'tamanho';
const FIRST_VENDOR_SHARE = 0.6;
const CUT_SHORT: Violation = {
  path: LENGTH_PATH,
  message: 'a resposta foi cortada no meio: escreva uma versão menor, com começo e fim',
};

export const LOOP_DEFAULTS = { calls: 4, deadlineMs: 40_000, finalReserveMs: 12_000 } as const;

export interface LoopPolicy {
  tier: ModelTier;
  routes: readonly TierRoute[];
  reason: string;
  calls: number;
  deadlineMs: number;
}

export interface LoopRequest {
  taskId: string;
  promptVersion: string;
  userId: string | null;
  system: string;
  messages: readonly GatewayMessage[];
  gate: ToolGate;
  policy: LoopPolicy;
  review?: (text: string) => Promise<readonly Violation[]>;
}

export interface LoopOutcome {
  text: string;
  steps: number;
  violations: readonly Violation[];
  forcedFinal: boolean;
  corrected: boolean;
  costBrl: number;
}

export interface LoopGateway {
  complete(request: GatewayRequest): Promise<GatewayResult>;
}

export class ToolLoopError extends Error {
  constructor(
    readonly writesAttempted: number,
    options: { cause: unknown },
  ) {
    super('o laço do agente não terminou', options);
    this.name = 'ToolLoopError';
  }
}

interface Turn {
  request: LoopRequest;
  messages: GatewayMessage[];
  tools: ToolSpec[];
  deadline: number;
  loopId: string;
  costBrl: number;
}

function correctionOf(violations: readonly Violation[]): string {
  return `Essa resposta não pode ir para o aluno: ${violations
    .map((violation) => violation.message)
    .join('; ')}. Reescreva só a mensagem para o aluno, sem chamar ferramentas.`;
}

function pinned(routes: readonly TierRoute[], result: GatewayResult): TierRoute[] {
  const used = routes.find(
    (route) => route.vendor === result.vendor && route.model === result.model,
  );
  return used ? [used] : [...routes];
}

function sharing(routes: readonly TierRoute[], remainingMs: number): TierRoute[] {
  const share = Math.max(1, Math.floor(remainingMs * FIRST_VENDOR_SHARE));
  return routes.map((route, index) =>
    index < routes.length - 1 ? { ...route, timeoutMs: Math.min(route.timeoutMs, share) } : route,
  );
}

async function reviewed(
  { text, truncated }: GatewayResult,
  review: LoopRequest['review'],
): Promise<readonly Violation[]> {
  const found = review ? await review(text) : [];
  return truncated ? [...found, CUT_SHORT] : found;
}

function assistantOf(result: GatewayResult, toolCalls?: readonly ToolCall[]): GatewayMessage {
  return {
    role: 'assistant',
    content: result.text,
    ...(toolCalls?.length ? { toolCalls } : {}),
    ...(result.reasoning ? { reasoning: result.reasoning } : {}),
  };
}

export class ToolLoop {
  constructor(
    private readonly gateway: LoopGateway,
    private readonly clock: () => number = Date.now,
  ) {}

  async run(request: LoopRequest): Promise<LoopOutcome> {
    const { gate, policy } = request;
    const turn: Turn = {
      request,
      messages: [...request.messages],
      tools: gate.specs(),
      deadline: this.clock() + policy.deadlineMs,
      loopId: randomUUID(),
      costBrl: 0,
    };
    let routes: readonly TierRoute[] = policy.routes;
    for (let step = 1; ; step += 1) {
      const forcedFinal =
        step >= policy.calls ||
        turn.deadline - this.clock() < LOOP_DEFAULTS.finalReserveMs ||
        gate.stopped;
      const result = await this.ask(turn, routes, { loopId: turn.loopId, step, forcedFinal });
      routes = pinned(routes, result);
      const calls = forcedFinal ? [] : (result.toolCalls ?? []);
      if (calls.length === 0) return this.finish(turn, routes, result, step, forcedFinal);
      turn.messages.push(assistantOf(result, calls));
      turn.messages.push(...(await this.execute(turn, calls, step)));
    }
  }

  private async execute(
    turn: Turn,
    calls: readonly ToolCall[],
    step: number,
  ): Promise<GatewayMessage[]> {
    const { gate } = turn.request;
    const startedAt = this.clock();
    const remaining = () => turn.deadline - this.clock();
    const indexed = calls.map((call, index) => ({ call, index }));
    const outputs: string[] = [];
    const run = async ({ call, index }: { call: ToolCall; index: number }) => {
      outputs[index] = await gate.call(call, step, remaining());
    };
    await Promise.all(indexed.filter(({ call }) => gate.effectOf(call.name) === 'READ').map(run));
    for (const entry of indexed.filter(({ call }) => gate.effectOf(call.name) !== 'READ')) {
      await run(entry);
    }
    turn.deadline += this.clock() - startedAt;
    return calls.map((call, index) => ({
      role: 'tool',
      toolCallId: call.id,
      content: outputs[index] as string,
    }));
  }

  private async finish(
    turn: Turn,
    routes: readonly TierRoute[],
    result: GatewayResult,
    step: number,
    forcedFinal: boolean,
  ): Promise<LoopOutcome> {
    const { review } = turn.request;
    const violations = await reviewed(result, review);
    if (violations.length === 0) {
      const { costBrl } = turn;
      return { text: result.text, steps: step, violations, forcedFinal, corrected: false, costBrl };
    }
    turn.messages.push(...(result.text.trim() ? [assistantOf(result)] : []), {
      role: 'user',
      content: correctionOf(violations),
    });
    const corrected = await this.ask(
      turn,
      routes.map(forCorrection),
      { loopId: turn.loopId, step: step + 1, forcedFinal: true },
      true,
    );
    const remaining = await reviewed(corrected, review);
    return {
      text: corrected.text,
      steps: step + 1,
      violations: remaining,
      forcedFinal: true,
      corrected: true,
      costBrl: turn.costBrl,
    };
  }

  private async ask(
    turn: Turn,
    routes: readonly TierRoute[],
    trace: LoopTrace,
    correction = false,
  ): Promise<GatewayResult> {
    const { request } = turn;
    const failed = (cause: unknown) => new ToolLoopError(request.gate.writesAttempted, { cause });
    let result: GatewayResult;
    try {
      result = await this.gateway.complete({
        tier: request.policy.tier,
        taskId: request.taskId,
        promptVersion: request.promptVersion,
        userId: request.userId,
        system: request.system,
        messages: [...turn.messages],
        json: false,
        tools: turn.tools,
        toolChoice: trace.forcedFinal ? 'none' : 'auto',
        deadline: turn.deadline,
        routeOverrides: sharing(routes, turn.deadline - this.clock()),
        trace,
        routeReason: request.policy.reason,
        ...(correction ? { correction } : {}),
      });
    } catch (cause) {
      throw failed(cause);
    }
    turn.costBrl += result.costBrl;
    if (!result.toolCalls?.length && hasToolMarkup(result.text)) {
      throw failed(new Error('o modelo escreveu a chamada de ferramenta como texto'));
    }
    return result;
  }
}
