import { Inject, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../config';
import { modelRuns } from '../database/schema';
import { TenantDatabase } from '../database/tenant-database.service';
import {
  type DataClass,
  type GatewayMessage,
  type GatewayRequest,
  type GatewayResult,
  type ModelVendor,
  type ModelVendorClient,
  type TierRoute,
  TierUnavailableError,
  VendorError,
} from './ai.types';
import { CircuitBreaker } from './circuit-breaker';
import { ModelTierConfig } from './model-tier-config';
import { scrubContacts } from './pii-scrubber';
import { costBrl } from './pricing';

export const MODEL_VENDOR_CLIENTS = Symbol('MOVIVO_MODEL_VENDOR_CLIENTS');

export const MIN_REMAINING_MS = 3_000;
const RETRY_DELAY_MS = 200;

export interface ModelRunRecord {
  userId: string | null;
  taskId: string;
  promptVersion: string;
  tier: string;
  vendor: ModelVendor | null;
  model: string | null;
  dataClass: DataClass;
  status: 'COMPLETED' | 'FAILED';
  attempt: number;
  tokensInput: number;
  tokensCached: number;
  tokensOutput: number;
  costBrl: number;
  latencyMs: number;
  errorCode: string | null;
  inputSnapshot: Record<string, string | number>;
}

@Injectable()
export class ModelRunRecorder {
  constructor(private readonly db: TenantDatabase) {}

  async record(run: ModelRunRecord): Promise<string> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.insert(modelRuns).values(run).returning({ id: modelRuns.id }),
    );
    if (!row) throw new Error('falha ao registrar model_run');
    return row.id;
  }
}

function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function hasMedia(messages: GatewayMessage[]): boolean {
  return messages.some(
    (message) =>
      typeof message.content !== 'string' && message.content.some((p) => p.type !== 'text'),
  );
}

function scrubMessages(request: GatewayRequest): GatewayMessage[] {
  return request.messages.map((message) => ({
    ...message,
    content:
      typeof message.content === 'string'
        ? scrubContacts(message.content)
        : message.content.map((part) =>
            part.type === 'text' ? { ...part, text: scrubContacts(part.text) } : part,
          ),
  }));
}

function messageShape(message: GatewayMessage): unknown {
  const content =
    typeof message.content === 'string'
      ? message.content
      : message.content.map((p) => (p.type === 'text' ? p.text : `[${p.type}:${p.base64.length}]`));
  if (!message.toolCalls?.length && !message.toolCallId) return content;
  return {
    content,
    toolCallId: message.toolCallId ?? null,
    toolCalls: (message.toolCalls ?? []).map((call) => [call.id, call.name, call.arguments.length]),
  };
}

function snapshotOf(
  request: GatewayRequest,
  messages: GatewayMessage[],
): Record<string, string | number> {
  const { system, tools, trace } = request;
  return {
    systemSha256: sha256(system),
    messagesSha256: sha256(JSON.stringify(messages.map(messageShape))),
    systemChars: system.length,
    messageCount: messages.length,
    ...(tools?.length
      ? {
          tools: tools.map((tool) => tool.name).join(','),
          toolChoice: request.toolChoice ?? 'auto',
        }
      : {}),
    ...(trace
      ? {
          loopId: trace.loopId,
          step: trace.step,
          forcedFinal: trace.forcedFinal ? 1 : 0,
        }
      : request.executionId
        ? { loopId: request.executionId }
        : {}),
    ...(request.routeReason ? { routeReason: request.routeReason } : {}),
    ...(request.correction ? { correction: 1 } : {}),
  };
}

function remainingMs(request: GatewayRequest): number {
  return request.deadline === undefined ? Number.POSITIVE_INFINITY : request.deadline - Date.now();
}

function errorCode(error: unknown): string {
  if (error instanceof VendorError) return `VENDOR_${error.kind}`;
  return error instanceof Error ? error.name.slice(0, 40) : 'UNKNOWN_ERROR';
}

@Injectable()
export class ModelGateway {
  private readonly breakers = new Map<string, CircuitBreaker>();
  private readonly clients: Map<ModelVendor, ModelVendorClient>;

  constructor(
    @Inject(MODEL_VENDOR_CLIENTS) clients: readonly ModelVendorClient[],
    private readonly tiers: ModelTierConfig,
    private readonly runs: ModelRunRecorder,
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.clients = new Map(clients.map((client) => [client.vendor, client]));
    this.logger.setContext(ModelGateway.name);
  }

  async routesFor(tier: GatewayRequest['tier']): Promise<TierRoute[]> {
    return this.tiers.routesFor(tier);
  }

  async complete(request: GatewayRequest): Promise<GatewayResult> {
    const dataClass: DataClass = request.dataClass ?? 'HEALTH';
    const needsVision = hasMedia(request.messages);
    const messages = scrubMessages(request);
    const snapshot = snapshotOf(request, messages);
    const routes = request.routeOverrides?.length
      ? request.routeOverrides
      : request.routeOverride
        ? [request.routeOverride]
        : await this.tiers.routesFor(request.tier);
    const requestedAt = Date.now();
    const refusals: string[] = [];
    const snapshotNow = () =>
      refusals.length > 0 ? { ...snapshot, failover: refusals.join(',') } : snapshot;
    let lastError: unknown = new Error('nenhuma rota elegível');

    for (const [index, route] of routes.entries()) {
      const client = this.clients.get(route.vendor);
      if (remainingMs(request) < MIN_REMAINING_MS) {
        lastError = new Error('prazo da mensagem esgotado');
        break;
      }
      const skip = this.skipReason(
        client,
        route,
        dataClass,
        needsVision,
        Boolean(request.tools?.length),
      );
      if (skip || !client) {
        this.logger.debug({ tier: request.tier, vendor: route.vendor, skip }, 'rota pulada');
        continue;
      }
      const breaker = this.breakerFor(route);
      const attempt = index + 1;
      const startedAt = Date.now();
      try {
        const result = await this.callWithRetry(client, route, request, messages);
        breaker.recordSuccess();
        const latencyMs = Date.now() - startedAt;
        const cost = costBrl(
          route.model,
          result.usage,
          this.config.llm.usdBrlRate,
          new Date(startedAt),
        );
        const modelRunId = await this.record({
          userId: request.userId,
          taskId: request.taskId,
          promptVersion: request.promptVersion,
          tier: request.tier,
          vendor: route.vendor,
          model: route.model,
          dataClass,
          status: 'COMPLETED',
          attempt,
          tokensInput: result.usage.tokensInput,
          tokensCached: result.usage.tokensCached,
          tokensOutput: result.usage.tokensOutput,
          costBrl: cost,
          latencyMs,
          errorCode: null,
          inputSnapshot: snapshotNow(),
        });
        return {
          text: result.text,
          ...(result.toolCalls ? { toolCalls: result.toolCalls } : {}),
          ...(result.reasoning ? { reasoning: result.reasoning } : {}),
          ...(result.truncated ? { truncated: true } : {}),
          vendor: route.vendor,
          model: route.model,
          usage: result.usage,
          latencyMs,
          costBrl: cost,
          modelRunId,
        };
      } catch (error) {
        lastError = error;
        if (error instanceof VendorError && error.kind === 'CLIENT') {
          breaker.release();
          if (!request.tools?.length) {
            const waitedMs = Date.now() - requestedAt;
            await this.recordFailure(request, dataClass, route, attempt, snapshot, error, waitedMs);
            throw error;
          }
        } else {
          breaker.recordFailure();
        }
        refusals.push([route.vendor, errorCode(error), route.model].join(':'));
        this.logger.warn(
          { tier: request.tier, vendor: route.vendor, model: route.model, err: errorCode(error) },
          'rota falhou — failover para a próxima',
        );
      }
    }

    await this.recordFailure(
      request,
      dataClass,
      null,
      routes.length,
      snapshotNow(),
      lastError,
      Date.now() - requestedAt,
    );
    throw new TierUnavailableError(request.tier, `tier ${request.tier} indisponível`, {
      cause: lastError,
    });
  }

  private skipReason(
    client: ModelVendorClient | undefined,
    route: TierRoute,
    dataClass: DataClass,
    needsVision: boolean,
    needsTools: boolean,
  ): string | null {
    if (!client) return 'fornecedor sem adaptador';
    if (needsTools && !client.supportsTools?.(route.model)) return 'fornecedor sem ferramentas';
    if (!client.canProcess(dataClass)) return 'sem diligência para a classe de dado';
    if (!client.hasCredentials()) return 'sem chave';
    if (needsVision && !route.vision) return 'modelo sem visão';
    if (!this.breakerFor(route).allow()) return 'circuito aberto';
    return null;
  }

  private breakerFor(route: TierRoute): CircuitBreaker {
    const key = `${route.vendor}:${route.model}`;
    let breaker = this.breakers.get(key);
    if (!breaker) {
      breaker = new CircuitBreaker();
      this.breakers.set(key, breaker);
    }
    return breaker;
  }

  private async callWithRetry(
    client: ModelVendorClient,
    route: TierRoute,
    request: GatewayRequest,
    messages: GatewayMessage[],
  ) {
    const call = async () => {
      const controller = new AbortController();
      const timer = setTimeout(
        () => controller.abort(),
        Math.min(route.timeoutMs, remainingMs(request)),
      );
      try {
        return await client.complete(
          {
            model: route.model,
            system: request.system,
            messages,
            maxOutputTokens: route.maxOutputTokens,
            temperature: route.temperature,
            json: request.json,
            ...(route.reasoningEffort ? { reasoningEffort: route.reasoningEffort } : {}),
            ...(request.tools?.length
              ? { tools: request.tools, toolChoice: request.toolChoice ?? 'auto' }
              : {}),
          },
          controller.signal,
        );
      } finally {
        clearTimeout(timer);
      }
    };
    try {
      return await call();
    } catch (error) {
      if (!(error instanceof VendorError && error.kind === 'TRANSIENT')) throw error;
      if (remainingMs(request) < MIN_REMAINING_MS + RETRY_DELAY_MS) throw error;
      await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
      return call();
    }
  }

  private async record(run: ModelRunRecord): Promise<string | null> {
    try {
      return await this.runs.record(run);
    } catch (error) {
      this.logger.error(
        { taskId: run.taskId, vendor: run.vendor, model: run.model, err: errorCode(error) },
        'chamada de modelo sem registro',
      );
      return null;
    }
  }

  private async recordFailure(
    request: GatewayRequest,
    dataClass: DataClass,
    route: TierRoute | null,
    attempt: number,
    snapshot: Record<string, string | number>,
    error: unknown,
    latencyMs: number,
  ): Promise<void> {
    await this.record({
      userId: request.userId,
      taskId: request.taskId,
      promptVersion: request.promptVersion,
      tier: request.tier,
      vendor: route?.vendor ?? null,
      model: route?.model ?? null,
      dataClass,
      status: 'FAILED',
      attempt,
      tokensInput: 0,
      tokensCached: 0,
      tokensOutput: 0,
      costBrl: 0,
      latencyMs,
      errorCode: errorCode(error),
      inputSnapshot: snapshot,
    });
  }
}
