import type { ScrubUser } from './pii-scrubber';

export type ModelTier = 'FAST' | 'STANDARD' | 'REASONING' | 'VISION';
export const MODEL_TIERS: readonly ModelTier[] = ['FAST', 'STANDARD', 'REASONING', 'VISION'];

export type ModelVendor = 'DEEPSEEK' | 'OPENAI' | 'ANTHROPIC' | 'GEMINI';
export const MODEL_VENDORS: readonly ModelVendor[] = ['DEEPSEEK', 'OPENAI', 'ANTHROPIC'];

export type DataClass = 'HEALTH' | 'NON_HEALTH';

export type MessagePart =
  | { type: 'text'; text: string }
  | { type: 'image'; mediaType: 'image/jpeg' | 'image/png' | 'image/webp'; base64: string }
  | { type: 'document'; mediaType: 'application/pdf'; base64: string; fileName: string };

export interface GatewayMessage {
  role: 'user' | 'assistant';
  content: string | MessagePart[];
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

export type ReasoningEffort = 'low' | 'high' | 'max';
export const REASONING_EFFORTS: readonly ReasoningEffort[] = ['low', 'high', 'max'];

export interface GatewayRequest {
  tier: ModelTier;
  taskId: string;
  promptVersion: string;
  userId: string | null;
  scrubUser?: ScrubUser;
  dataClass?: DataClass;
  system: string;
  messages: GatewayMessage[];
  json: boolean;
  routeOverride?: TierRoute;
  routeOverrides?: TierRoute[];
}

export interface GatewayUsage {
  tokensInput: number;
  tokensCached: number;
  tokensOutput: number;
}

export interface GatewayResult {
  text: string;
  vendor: ModelVendor;
  model: string;
  usage: GatewayUsage;
  latencyMs: number;
  costBrl: number;
  modelRunId: string;
}

export interface VendorRequest {
  model: string;
  system: string;
  messages: GatewayMessage[];
  maxOutputTokens: number;
  temperature: number;
  json: boolean;
  reasoningEffort?: ReasoningEffort;
}

export interface VendorResult {
  text: string;
  usage: GatewayUsage;
}

export interface ModelVendorClient {
  readonly vendor: ModelVendor;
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
