import { createHash } from 'node:crypto';

import type { ToolCall, ToolSpec } from '../ai/ai.types';
import { withoutAccessLinks } from '../ai/pii-scrubber';
import {
  refused,
  toolSpecOf,
  type AgentTool,
  type ToolContext,
  type ToolEffect,
  type ToolFacts,
  type ToolRefusal,
  type ToolResult,
} from './agent-tool';

export interface ToolLedger {
  claim(key: string, ttlSeconds: number): Promise<boolean>;
  release(key: string): Promise<void>;
  spend(key: string, limit: number, windowSeconds: number): Promise<boolean>;
}

export interface ToolGateLog {
  info(fields: Record<string, unknown>, message: string): void;
}

const HOUR_SECONDS = 3_600;
const DAY_SECONDS = 86_400;

export const TOOL_LIMITS = {
  callsPerMessage: 8,
  writesPerMessage: 3,
  askingPerMessage: 1,
  refusalsPerMessage: 3,
  writesPerHour: 20,
  callsPerDay: 200,
  resultChars: 1_500,
  claimTtlSeconds: DAY_SECONDS,
} as const;

const COUNTED_REFUSALS: ReadonlySet<ToolRefusal> = new Set(['NEGADO', 'INVALIDO']);
const OUTCOMES: ReadonlySet<ToolResult['status']> = new Set([
  'DONE',
  'INFO',
  'ASKED',
  'PENDING_CONFIRMATION',
  'ALREADY_DONE',
  'FORWARDED',
]);
const ASKING_OUTCOMES: ReadonlySet<ToolResult['status']> = new Set([
  'ASKED',
  'PENDING_CONFIRMATION',
]);
const COMPLETED_OUTCOMES: ReadonlySet<ToolResult['status']> = new Set(['DONE', 'ALREADY_DONE']);
const ANSWERING_OUTCOMES: ReadonlySet<ToolResult['status']> = new Set(['INFO', 'DONE']);
const DELIMITER = /<\s*(\/?)\s*(dados|ferramenta)/gi;
const EXCERPT_MIN_CHARS = 4;
const NUMBER = /(\d+(?:[.,]\d+)?)(\s*(?:kg|quilos?|litros?|l)?\s+e\s+mei[oa]\b)?/gi;

export function neutralizeDelimiters(text: string): string {
  return text.replace(DELIMITER, '‹$1$2');
}

function plain(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

export function numbersIn(text: string): number[] {
  return [...text.matchAll(NUMBER)].map(
    ([, digits = '', half]) => Number(digits.replace(',', '.')) + (half ? 0.5 : 0),
  );
}

function clipped(facts: ToolFacts, limit: number): ToolFacts {
  if (JSON.stringify(facts).length <= limit) return facts;
  const share = Math.floor(limit / Object.keys(facts).length);
  return Object.fromEntries(
    Object.entries(facts).map(([name, value]) => [
      name,
      typeof value === 'string' && value.length > share ? `${value.slice(0, share)}…` : value,
    ]),
  );
}

function parsedArguments(text: string): unknown {
  try {
    return JSON.parse(text || '{}');
  } catch {
    return undefined;
  }
}

function excerptOf(input: unknown): string | undefined {
  const excerpt = (input as { trecho?: unknown } | null)?.trecho;
  return typeof excerpt === 'string' ? excerpt : undefined;
}

export class ToolGate {
  private calls = 0;
  private writes = 0;
  private asking = 0;
  private refusals = 0;
  private taintedAt = Number.POSITIVE_INFINITY;
  private quotaHit = false;
  private readonly seen = new Map<string, { step: number; result?: ToolResult }>();
  private readonly attempted = new Set<string>();
  private readonly settled = new Set<string>();
  private readonly sent: string[] = [];
  private readonly confirmed: string[] = [];
  private completed = 0;
  private askedStudent = false;
  private sentToTeam = false;
  private answeredStudent = false;

  constructor(
    private readonly tools: readonly AgentTool[],
    private readonly context: ToolContext,
    private readonly ledger: ToolLedger,
    private readonly log: ToolGateLog,
  ) {}

  specs(): ToolSpec[] {
    return this.tools.map(toolSpecOf);
  }

  effectOf(name: string): ToolEffect | null {
    return this.tools.find((tool) => tool.name === name)?.effect ?? null;
  }

  get stopped(): boolean {
    return (
      this.refusals >= TOOL_LIMITS.refusalsPerMessage ||
      this.calls >= TOOL_LIMITS.callsPerMessage ||
      this.quotaHit
    );
  }

  get quotaExceeded(): boolean {
    return this.quotaHit;
  }

  get writesAttempted(): number {
    return this.writes;
  }

  get writesCompleted(): number {
    return this.completed;
  }

  settledTools(): readonly string[] {
    return [...this.settled];
  }

  unsettledTools(): readonly string[] {
    return [...this.attempted].filter((name) => !this.settled.has(name));
  }

  get asked(): boolean {
    return this.askedStudent;
  }

  get answered(): boolean {
    return this.answeredStudent;
  }

  get forwarded(): boolean {
    return this.sentToTeam;
  }

  literals(): readonly string[] {
    return this.sent;
  }

  confirmations(): readonly string[] {
    return this.confirmed;
  }

  async call(call: ToolCall, step: number, remainingMs: number): Promise<string> {
    const started = Date.now();
    const tool = this.tools.find((candidate) => candidate.name === call.name);
    let failure: string | undefined;
    const result = await this.resolve(tool, call, step).catch((error: unknown) => {
      failure = error instanceof Error ? error.name : 'erro desconhecido';
      return refused('FALHOU');
    });
    if (tool && tool.effect !== 'READ') this.note(tool.name, result);
    const refusal = !OUTCOMES.has(result.status);
    this.log.info(
      {
        event: refusal ? 'agent_tool_denied' : 'agent_tool_called',
        tool: tool?.name ?? 'desconhecida',
        effect: tool?.effect ?? null,
        status: result.status,
        ...(refusal ? { reason: failure ?? result.facts.motivo ?? null } : {}),
        step,
        ms: Date.now() - started,
        remainingMs,
        correlationId: this.context.correlationId,
      },
      refusal ? 'ferramenta negada' : 'ferramenta chamada',
    );
    return this.serialize(result, tool?.resultChars ?? TOOL_LIMITS.resultChars);
  }

  private note(name: string, result: ToolResult): void {
    this.attempted.add(name);
    if (COMPLETED_OUTCOMES.has(result.status)) this.settled.add(name);
    if (result.status === 'FORWARDED' || result.forwarded) this.sentToTeam = true;
  }

  private async resolve(
    tool: AgentTool | undefined,
    call: ToolCall,
    step: number,
  ): Promise<ToolResult> {
    this.calls += 1;
    if (this.calls > TOOL_LIMITS.callsPerMessage) return refused('LIMITE', 'deixe para depois');
    if (!tool) return this.refuse('NEGADO', 'ferramenta fora da lista');
    if (step > this.taintedAt && tool.effect !== 'READ') {
      return this.refuse('NEGADO', 'depois da evidência, só leitura');
    }
    const parsed = tool.input.safeParse(parsedArguments(call.arguments));
    if (!parsed.success) return this.refuse('INVALIDO', 'argumentos inválidos');
    if (!this.quoted(tool, parsed.data)) return this.refuse('INVALIDO', 'trecho fora da mensagem');
    const signature = createHash('sha256')
      .update(`${tool.name}:${JSON.stringify(parsed.data)}`)
      .digest('hex');
    const earlier = this.seen.get(signature);
    if (earlier && earlier.step !== step) {
      const known = earlier.result ?? refused('FALHOU');
      return COMPLETED_OUTCOMES.has(known.status) ? { status: 'ALREADY_DONE', facts: {} } : known;
    }
    const writes = tool.effect !== 'READ';
    const asks = Boolean(tool.asks) || tool.effect === 'CONFIRM';
    if (writes && this.writes >= TOOL_LIMITS.writesPerMessage) {
      return refused('LIMITE', 'deixe para depois');
    }
    if (asks && this.asking >= TOOL_LIMITS.askingPerMessage) {
      return refused('LIMITE', 'deixe para depois');
    }
    const attempt: { step: number; result?: ToolResult } = { step };
    this.seen.set(signature, attempt);
    const claimKey = `${this.context.correlationId}:${call.id}`;
    if (!(await this.ledger.claim(claimKey, TOOL_LIMITS.claimTtlSeconds))) {
      return { status: 'ALREADY_DONE', facts: {} };
    }
    if (!(await this.withinQuota(tool, writes))) {
      this.quotaHit = true;
      return refused('LIMITE', 'cota do aluno');
    }
    const repeatKey = `repeat:${this.context.userId}:${signature}`;
    if (tool.repeatWindowSeconds) {
      const first = await this.ledger.claim(repeatKey, tool.repeatWindowSeconds);
      if (!first) return { status: 'ALREADY_DONE', facts: {} };
    }
    if (writes) this.writes += 1;
    if (tool.taints) this.taintedAt = Math.min(this.taintedAt, step);
    let completed = false;
    let result: ToolResult;
    try {
      result = await tool.perform(this.context, parsed.data);
      completed = COMPLETED_OUTCOMES.has(result.status);
    } finally {
      if (tool.repeatWindowSeconds && !completed) await this.ledger.release(repeatKey);
    }
    attempt.result = result;
    if (ASKING_OUTCOMES.has(result.status)) {
      this.askedStudent = true;
      if (asks) this.asking += 1;
    }
    if (writes && completed) this.completed += 1;
    if (result.literal) this.sent.push(result.literal);
    if (result.literal && !result.confirmation && ANSWERING_OUTCOMES.has(result.status)) {
      this.answeredStudent = true;
    }
    if (result.confirmation) this.confirmed.push(result.confirmation);
    return result;
  }

  private refuse(status: ToolRefusal, reason: string): ToolResult {
    if (COUNTED_REFUSALS.has(status)) this.refusals += 1;
    return refused(status, reason);
  }

  private quoted(tool: AgentTool, input: unknown): boolean {
    const excerpt = excerptOf(input);
    if (excerpt === undefined) return true;
    const quote = plain(excerpt);
    const sources = [this.context.currentMessage, this.context.pendingText ?? ''].map(plain);
    const cited = sources.some(
      (source) =>
        source === quote ||
        (quote.length >= EXCERPT_MIN_CHARS && ` ${source} `.includes(` ${quote} `)),
    );
    if (!quote || !cited) return false;
    const said = numbersIn(excerpt);
    return (tool.quotedNumbers?.(input) ?? []).every((value) => said.includes(value));
  }

  private async withinQuota(tool: AgentTool, writes: boolean): Promise<boolean> {
    const { userId } = this.context;
    const spends = [
      this.ledger.spend(`calls:${userId}`, TOOL_LIMITS.callsPerDay, DAY_SECONDS),
      ...(writes
        ? [this.ledger.spend(`writes:${userId}`, TOOL_LIMITS.writesPerHour, HOUR_SECONDS)]
        : []),
      ...(tool.dailyLimit
        ? [this.ledger.spend(`tool:${tool.name}:${userId}`, tool.dailyLimit, DAY_SECONDS)]
        : []),
    ];
    return (await Promise.all(spends)).every(Boolean);
  }

  private serialize(result: ToolResult, limit: number): string {
    const facts = {
      ...result.facts,
      ...(result.literal ? { enviadoAoAluno: result.literal } : {}),
    };
    const body = JSON.stringify({ status: result.status, ...clipped(facts, limit) });
    return withoutAccessLinks(neutralizeDelimiters(body));
  }
}
