import {
  type DataClass,
  type GatewayMessage,
  type MessagePart,
  type ModelVendor,
  type ModelVendorClient,
  type VendorRequest,
  type VendorResult,
  VendorError,
} from './ai.types';
import { resolveSecret, type SecretSource } from '../config/secret-source';
import {
  anthropicOutput,
  MAX_TOKENS_STOP,
  readAnthropicStream,
  type AnthropicBlock,
  type AnthropicUsage,
} from './anthropic-stream';
import {
  type ChatCompletionStreamResult,
  type ChatCompletionUsage,
  LENGTH_FINISH,
  readChatCompletionStream,
} from './chat-completion-stream';
import { anthropicGeneration, openAiGeneration } from './reasoning-params';
import {
  anthropicAssistantBlocks,
  anthropicToolResult,
  anthropicTools,
  type ChatCompletionsToolCall,
  chatCompletionsToolFields,
  chatCompletionsTools,
  reasoningFrom,
  toolCallsFrom,
} from './tool-wire';

const DEEPSEEK_URL = 'https://api.deepseek.com/chat/completions';
const OPENAI_URL = 'https://api.openai.com/v1/chat/completions';
const ANTHROPIC_URL = 'https://api.anthropic.com/v1/messages';
const ANTHROPIC_VERSION = '2023-06-01';
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

export function classifyStatus(vendor: ModelVendor, status: number, body: string): VendorError {
  if (
    status === 429 &&
    /insufficient_quota|credit_balance|exceeded your current quota/i.test(body)
  ) {
    return new VendorError('AUTH', vendor, '429 saldo ou cota do fornecedor');
  }
  if (status === 429) return new VendorError('RATE_LIMIT', vendor, '429 rate limit');
  if (status === 401 || status === 402 || status === 403) {
    return new VendorError('AUTH', vendor, `${status} credencial ou saldo do fornecedor`);
  }
  if (status === 400 && /credit balance|billing|quota|insufficient/i.test(body)) {
    return new VendorError('AUTH', vendor, `${status} saldo ou cota do fornecedor`);
  }
  if (status >= 500) return new VendorError('SERVER', vendor, `${status} erro do servidor`);
  return new VendorError('CLIENT', vendor, `${status}: ${errorKindOf(body)}`);
}

const ERROR_KIND = /^[A-Za-z0-9_.-]{1,60}$/;

function errorKindOf(body: string): string {
  try {
    const parsed = JSON.parse(body) as { error?: { type?: unknown; code?: unknown } };
    const kind = parsed.error?.type ?? parsed.error?.code;
    return typeof kind === 'string' && ERROR_KIND.test(kind) ? kind : 'erro do cliente';
  } catch {
    return 'erro do cliente';
  }
}

function classifyNetwork(vendor: ModelVendor, cause: unknown): VendorError {
  const name = (cause as { name?: string })?.name;
  if (name === 'AbortError') return new VendorError('TIMEOUT', vendor, 'timeout', { cause });
  return new VendorError('TRANSIENT', vendor, 'erro de rede', { cause });
}

function classifyBody(vendor: ModelVendor, cause: unknown): VendorError {
  const name = (cause as { name?: string })?.name;
  if (name === 'AbortError') return new VendorError('TIMEOUT', vendor, 'timeout', { cause });
  return new VendorError('TRANSIENT', vendor, 'resposta interrompida ou inválida', { cause });
}

async function send(
  vendor: ModelVendor,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: 'POST',
      signal,
      headers: { 'content-type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  } catch (cause) {
    throw classifyNetwork(vendor, cause);
  }
  if (!res.ok) throw classifyStatus(vendor, res.status, await res.text());
  return res;
}

async function readBody<T>(vendor: ModelVendor, read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (cause) {
    throw classifyBody(vendor, cause);
  }
}

async function post(
  vendor: ModelVendor,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  signal: AbortSignal,
): Promise<unknown> {
  const res = await send(vendor, url, headers, body, signal);
  return readBody(vendor, () => res.json());
}

async function openStream(
  vendor: ModelVendor,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<ReadableStream<Uint8Array>> {
  const res = await send(vendor, url, headers, body, signal);
  if (!res.body) throw new VendorError('SERVER', vendor, 'resposta sem corpo');
  return res.body;
}

async function postStream(
  vendor: ModelVendor,
  url: string,
  headers: Record<string, string>,
  body: Record<string, unknown>,
  signal: AbortSignal,
): Promise<ChatCompletionStreamResult> {
  const stream = await openStream(
    vendor,
    url,
    headers,
    { ...body, stream: true, stream_options: { include_usage: true } },
    signal,
  );
  return readBody(vendor, () => readChatCompletionStream(stream));
}

const PART_SEPARATOR = '\n\n';

function chatCompletionsPart(part: MessagePart) {
  if (part.type === 'text') return { type: 'text', text: part.text };
  if (part.type === 'document') {
    return {
      type: 'file',
      file: {
        filename: part.fileName,
        file_data: `data:${part.mediaType};base64,${part.base64}`,
      },
    };
  }
  return {
    type: 'image_url',
    image_url: { url: `data:${part.mediaType};base64,${part.base64}` },
  };
}

function chatCompletionsContent(content: GatewayMessage['content']) {
  if (typeof content === 'string') return content;
  if (content.every((part) => part.type === 'text')) {
    return content.map((part) => part.text).join(PART_SEPARATOR);
  }
  return content.map(chatCompletionsPart);
}

function chatCompletionsMessages(
  system: string,
  messages: GatewayMessage[],
  withReasoning = false,
) {
  return [
    { role: 'system', content: system },
    ...messages.map((message) => ({
      role: message.role,
      content: chatCompletionsContent(message.content),
      ...chatCompletionsToolFields(message, withReasoning),
    })),
  ];
}

interface ChatCompletionsReply {
  choices?: {
    message?: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: ChatCompletionsToolCall[];
    };
    finish_reason?: string | null;
  }[];
}

const cutShort = (truncated: boolean | undefined) => (truncated ? { truncated } : {});

function toolOutput(result: { reasoning?: string | null; toolCalls?: VendorResult['toolCalls'] }) {
  const reasoning = reasoningFrom(result.reasoning);
  return {
    ...(result.toolCalls?.length ? { toolCalls: result.toolCalls } : {}),
    ...(reasoning ? { reasoning } : {}),
  };
}

const TOOLS_ONLY_IN_RESPONSES = /^gpt-6/i;

abstract class BaseVendor implements ModelVendorClient {
  abstract readonly vendor: ModelVendor;

  constructor(
    private readonly apiKeySource: SecretSource,
    private readonly healthDataApproved: boolean,
  ) {}

  supportsTools(_model: string): boolean {
    return true;
  }

  protected get apiKey(): string | undefined {
    return resolveSecret(this.apiKeySource);
  }

  hasCredentials(): boolean {
    return Boolean(this.apiKey);
  }

  canProcess(dataClass: DataClass): boolean {
    return dataClass === 'NON_HEALTH' || this.healthDataApproved;
  }

  protected key(): string {
    if (!this.apiKey) {
      throw new VendorError('NO_CREDENTIALS', this.vendor, 'chave de API ausente');
    }
    return this.apiKey;
  }

  abstract complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult>;
}

export class OpenAiVendor extends BaseVendor {
  readonly vendor = 'OPENAI' as const;

  override supportsTools(model: string): boolean {
    return !TOOLS_ONLY_IN_RESPONSES.test(model);
  }

  async complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult> {
    const data = (await post(
      this.vendor,
      OPENAI_URL,
      { authorization: `Bearer ${this.key()}` },
      {
        model: request.model,
        ...openAiGeneration(request),
        ...(request.json ? { response_format: { type: 'json_object' } } : {}),
        ...chatCompletionsTools(request),
        messages: chatCompletionsMessages(request.system, request.messages),
      },
      signal,
    )) as ChatCompletionsReply & {
      usage?: {
        prompt_tokens?: number;
        completion_tokens?: number;
        prompt_tokens_details?: { cached_tokens?: number };
      };
    };
    const cached = data.usage?.prompt_tokens_details?.cached_tokens ?? 0;
    const choice = data.choices?.[0];
    const message = choice?.message;
    return {
      text: message?.content ?? '',
      ...cutShort(choice?.finish_reason === LENGTH_FINISH),
      ...toolOutput({ toolCalls: toolCallsFrom(message?.tool_calls) }),
      usage: {
        tokensInput: Math.max(0, (data.usage?.prompt_tokens ?? 0) - cached),
        tokensCached: cached,
        tokensOutput: data.usage?.completion_tokens ?? 0,
      },
    };
  }
}

export class DeepSeekVendor extends BaseVendor {
  readonly vendor = 'DEEPSEEK' as const;

  async complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult> {
    const headers = { authorization: `Bearer ${this.key()}` };
    const body = {
      model: request.model,
      max_tokens: request.maxOutputTokens,
      ...(request.reasoningEffort
        ? { thinking: { type: 'enabled' }, reasoning_effort: request.reasoningEffort }
        : { temperature: request.temperature, thinking: { type: 'disabled' } }),
      ...(request.json ? { response_format: { type: 'json_object' } } : {}),
      ...chatCompletionsTools(request),
      messages: chatCompletionsMessages(request.system, request.messages, true),
    };
    const { content, usage, reasoning, toolCalls, truncated } = request.reasoningEffort
      ? await postStream(this.vendor, DEEPSEEK_URL, headers, body, signal)
      : await this.completeAtOnce(headers, body, signal);
    const cached = usage?.prompt_cache_hit_tokens ?? 0;
    return {
      text: content,
      ...cutShort(truncated),
      ...toolOutput({ reasoning, toolCalls }),
      usage: {
        tokensInput:
          usage?.prompt_cache_miss_tokens ?? Math.max(0, (usage?.prompt_tokens ?? 0) - cached),
        tokensCached: cached,
        tokensOutput: usage?.completion_tokens ?? 0,
      },
    };
  }

  private async completeAtOnce(
    headers: Record<string, string>,
    body: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<ChatCompletionStreamResult> {
    const data = (await post(
      this.vendor,
      DEEPSEEK_URL,
      headers,
      body,
      signal,
    )) as ChatCompletionsReply & { usage?: ChatCompletionUsage };
    const choice = data.choices?.[0];
    const message = choice?.message;
    const toolCalls = toolCallsFrom(message?.tool_calls);
    return {
      content: message?.content ?? '',
      ...cutShort(choice?.finish_reason === LENGTH_FINISH),
      ...(data.usage ? { usage: data.usage } : {}),
      ...(message?.reasoning_content ? { reasoning: message.reasoning_content } : {}),
      ...(toolCalls ? { toolCalls } : {}),
    };
  }
}

function anthropicContent(content: GatewayMessage['content']) {
  return typeof content === 'string'
    ? content
    : content.map((part) =>
        part.type === 'text'
          ? {
              type: 'text',
              text: part.text,
              ...(part.cache ? { cache_control: { type: 'ephemeral' } } : {}),
            }
          : {
              type: part.type,
              source: { type: 'base64', media_type: part.mediaType, data: part.base64 },
            },
      );
}

function anthropicMessage(message: GatewayMessage) {
  if (!message.toolCalls?.length && !message.reasoning?.length) {
    return { role: message.role, content: anthropicContent(message.content) };
  }
  const content = anthropicContent(message.content);
  const text =
    typeof content === 'string' ? (content ? [{ type: 'text', text: content }] : []) : content;
  return { role: message.role, content: anthropicAssistantBlocks(message, text) };
}

function anthropicMessages(messages: GatewayMessage[]) {
  const out: { role: string; content: unknown }[] = [];
  let results: Record<string, unknown>[] | null = null;
  for (const message of messages) {
    if (message.role !== 'tool') {
      results = null;
      out.push(anthropicMessage(message));
    } else if (results) {
      results.push(anthropicToolResult(message));
    } else {
      results = [anthropicToolResult(message)];
      out.push({ role: 'user', content: results });
    }
  }
  return out;
}

function anthropicUsage(usage: AnthropicUsage | undefined) {
  const written = usage?.cache_creation_input_tokens ?? 0;
  return {
    tokensInput: (usage?.input_tokens ?? 0) + written,
    tokensCached: usage?.cache_read_input_tokens ?? 0,
    tokensOutput: usage?.output_tokens ?? 0,
    tokensCacheWrite: written,
  };
}

export class AnthropicVendor extends BaseVendor {
  readonly vendor = 'ANTHROPIC' as const;

  async complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult> {
    const headers = { 'x-api-key': this.key(), 'anthropic-version': ANTHROPIC_VERSION };
    const body = {
      model: request.model,
      ...anthropicGeneration(request),
      system: [{ type: 'text', text: request.system, cache_control: { type: 'ephemeral' } }],
      ...anthropicTools(request),
      messages: anthropicMessages(request.messages),
    };
    if (request.reasoningEffort) {
      const stream = await openStream(
        this.vendor,
        ANTHROPIC_URL,
        headers,
        { ...body, stream: true },
        signal,
      );
      const { usage, ...output } = await readBody(this.vendor, () => readAnthropicStream(stream));
      return { ...output, usage: anthropicUsage(usage) };
    }
    const data = (await post(this.vendor, ANTHROPIC_URL, headers, body, signal)) as {
      content?: AnthropicBlock[];
      usage?: AnthropicUsage;
      stop_reason?: string | null;
    };
    return {
      ...anthropicOutput(data.content ?? []),
      ...cutShort(data.stop_reason === MAX_TOKENS_STOP),
      usage: anthropicUsage(data.usage),
    };
  }
}

export class GeminiVendor implements ModelVendorClient {
  readonly vendor = 'GEMINI' as const;

  constructor(private readonly apiKeySource: SecretSource) {}

  private get apiKey(): string | undefined {
    return resolveSecret(this.apiKeySource);
  }

  hasCredentials(): boolean {
    return Boolean(this.apiKey);
  }

  canProcess(dataClass: DataClass): boolean {
    return dataClass === 'NON_HEALTH';
  }

  async complete(request: VendorRequest, signal: AbortSignal): Promise<VendorResult> {
    const key = this.apiKey;
    if (!key) throw new VendorError('NO_CREDENTIALS', this.vendor, 'chave de API ausente');
    if (!/^gemini-[a-z0-9.-]{2,60}$/.test(request.model)) {
      throw new VendorError('CLIENT', this.vendor, 'nome de modelo inválido');
    }
    const data = (await post(
      this.vendor,
      `${GEMINI_BASE}/${request.model}:generateContent`,
      { 'x-goog-api-key': key },
      {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: request.messages.map((message) => ({
          role: message.role === 'assistant' ? 'model' : 'user',
          parts:
            typeof message.content === 'string'
              ? [{ text: message.content }]
              : message.content.map((part) =>
                  part.type === 'text'
                    ? { text: part.text }
                    : { inlineData: { mimeType: part.mediaType, data: part.base64 } },
                ),
        })),
        generationConfig: {
          maxOutputTokens: request.maxOutputTokens,
          ...(request.json ? { responseMimeType: 'application/json' } : {}),
        },
      },
      signal,
    )) as {
      candidates?: {
        content?: { parts?: { text?: string; thought?: boolean }[] };
        finishReason?: string;
      }[];
      usageMetadata?: {
        promptTokenCount?: number;
        cachedContentTokenCount?: number;
        candidatesTokenCount?: number;
        thoughtsTokenCount?: number;
      };
    };
    const cached = data.usageMetadata?.cachedContentTokenCount ?? 0;
    const candidate = data.candidates?.[0];
    return {
      ...cutShort(candidate?.finishReason === 'MAX_TOKENS'),
      text: (candidate?.content?.parts ?? [])
        .filter((part) => !part.thought)
        .map((part) => part.text ?? '')
        .join(''),
      usage: {
        tokensInput: Math.max(0, (data.usageMetadata?.promptTokenCount ?? 0) - cached),
        tokensCached: cached,
        tokensOutput:
          (data.usageMetadata?.candidatesTokenCount ?? 0) +
          (data.usageMetadata?.thoughtsTokenCount ?? 0),
      },
    };
  }
}

const PROBE_URLS: Record<'DEEPSEEK' | 'OPENAI' | 'ANTHROPIC' | 'GROQ' | 'GEMINI', string> = {
  GEMINI: `${GEMINI_BASE}?pageSize=1`,
  DEEPSEEK: 'https://api.deepseek.com/models',
  OPENAI: 'https://api.openai.com/v1/models',
  ANTHROPIC: 'https://api.anthropic.com/v1/models?limit=1',
  GROQ: 'https://api.groq.com/openai/v1/models',
};

export async function probeVendorKey(
  vendor: keyof typeof PROBE_URLS,
  apiKey: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; message: string }> {
  const headers: Record<string, string> =
    vendor === 'ANTHROPIC'
      ? { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' }
      : vendor === 'GEMINI'
        ? { 'x-goog-api-key': apiKey }
        : { authorization: `Bearer ${apiKey}` };
  try {
    const response = await fetch(PROBE_URLS[vendor], {
      headers,
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) {
      return {
        ok: true,
        message:
          'Chave válida. Este teste não confere o saldo: se as chamadas falham, veja os créditos no provedor.',
      };
    }
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: 'O provedor recusou a chave (inválida ou revogada).' };
    }
    if (response.status === 402 || response.status === 429) {
      return { ok: false, message: 'Chave aceita, mas sem saldo ou cota no provedor.' };
    }
    return { ok: false, message: `O provedor respondeu ${response.status}.` };
  } catch {
    return { ok: false, message: 'Sem resposta do provedor (rede ou tempo esgotado).' };
  }
}

export async function probeGeminiModel(
  apiKey: string,
  model: string,
  timeoutMs = 8000,
): Promise<{ ok: boolean; message: string }> {
  if (!/^gemini-[a-z0-9.-]{2,60}$/.test(model)) {
    return { ok: false, message: 'Nome de modelo inválido.' };
  }
  try {
    const response = await fetch(`${GEMINI_BASE}/${model}`, {
      headers: { 'x-goog-api-key': apiKey },
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (response.ok) return { ok: true, message: `O Gemini reconheceu o modelo ${model}.` };
    if (response.status === 404) return { ok: false, message: `O modelo ${model} não existe.` };
    if (response.status === 401 || response.status === 403) {
      return { ok: false, message: 'A chave do Gemini foi recusada.' };
    }
    return { ok: false, message: `O Gemini respondeu ${response.status}.` };
  } catch {
    return { ok: false, message: 'Sem resposta do Gemini (rede ou tempo esgotado).' };
  }
}
