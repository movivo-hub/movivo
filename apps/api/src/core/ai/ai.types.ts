export type ModelTier = 'FAST' | 'STANDARD' | 'REASONING' | 'VISION';
export const MODEL_TIERS: readonly ModelTier[] = ['FAST', 'STANDARD', 'REASONING', 'VISION'];

export type ModelVendor = 'DEEPSEEK' | 'OPENAI' | 'ANTHROPIC' | 'GEMINI';
export const MODEL_VENDORS: readonly ModelVendor[] = ['DEEPSEEK', 'OPENAI', 'ANTHROPIC'];

export type DataClass = 'HEALTH' | 'NON_HEALTH';

export type MessagePart =
  | { type: 'text'; text: string; cache?: boolean }
  | { type: 'image'; mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }
  | { type: 'document'; mediaType: 'application/pdf'; base64: string; fileName: string };

export interface ToolSpec {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export type ToolChoice = 'auto' | 'none';

export type ReasoningBlock =
  { kind: 'text'; text: string; signature?: string } | { kind: 'redacted'; data: string };

export interface GatewayMessage {
  role: 'user' | 'assistant' | 'tool';
  content: string | MessagePart[];
  toolCalls?: readonly ToolCall[];
  toolCallId?: string;
  reasoning?: readonly ReasoningBlock[];
}

export interface LoopTrace {
  loopId: string;
  step: number;
  forcedFinal: boolean;
}

export interface TierRoute {
  vendor: ModelVendor;
  model: string;
  maxOutputTokens: number;
  timeoutMs: number;
  temperature: number;
  vision: boolean;
  reasoningEffort?: ReasoningEffort;
}

export type ReasoningEffort = 'low' | 'medium' | 'high' | 'max';
export const REASONING_EFFORTS: readonly ReasoningEffort[] = ['low', 'medium', 'high', 'max'];

export interface GatewayRequest {
  tier: ModelTier;
  taskId: string;
  promptVersion: string;
  userId: string | null;
  dataClass?: DataClass;
  system: string;
  messages: GatewayMessage[];
  json: boolean;
  routeOverride?: TierRoute;
  routeOverrides?: TierRoute[];
  tools?: readonly ToolSpec[];
  toolChoice?: ToolChoice;
  deadline?: number;
  trace?: LoopTrace;
  executionId?: string;
  routeReason?: string;
  correction?: boolean;
}

export interface GatewayUsage {
  tokensInput: number;
  tokensCached: number;
  tokensOutput: number;
  tokensCacheWrite?: number;
}

export interface GatewayResult {
  text: string;
  vendor: ModelVendor;
  model: string;
  usage: GatewayUsage;
  latencyMs: number;
  costBrl: number;
  modelRunId: string | null;
  toolCalls?: ToolCall[];
  reasoning?: ReasoningBlock[];
  truncated?: boolean;
}

export interface VendorRequest {
  model: string;
  system: string;
  messages: GatewayMessage[];
  maxOutputTokens: number;
  temperature: number;
  json: boolean;
  reasoningEffort?: ReasoningEffort;
  tools?: readonly ToolSpec[];
  toolChoice?: ToolChoice;
}

export interface VendorResult {
  text: string;
  usage: GatewayUsage;
  toolCalls?: ToolCall[];
  reasoning?: ReasoningBlock[];
  truncated?: boolean;
}

export interface ModelVendorClient {
  readonly vendor: ModelVendor;
  supportsTools?(model: string): boolean;
  hasCredentials(): boolean;
  canProcess(dataClass: DataClass): boolean;
  complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult>;
}

export type VendorErrorKind =
  'TRANSIENT' | 'RATE_LIMIT' | 'SERVER' | 'TIMEOUT' | 'NO_CREDENTIALS' | 'AUTH' | 'CLIENT';

export class VendorError extends Error {
  constructor(
    readonly kind: VendorErrorKind,
    readonly vendor: ModelVendor,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(`[${vendor}] ${message}`, options);
    this.name = 'VendorError';
  }
}

export class TierUnavailableError extends Error {
  constructor(
    readonly tier: ModelTier,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = 'TierUnavailableError';
  }
}
