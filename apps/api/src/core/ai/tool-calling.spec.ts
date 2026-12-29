import { afterEach, describe, expect, it, vi } from 'vitest';

import type { AppConfigService } from '../config';
import {
  type GatewayMessage,
  type GatewayRequest,
  type ModelVendor,
  type ModelVendorClient,
  type TierRoute,
  TierUnavailableError,
  type VendorRequest,
  type VendorResult,
  VendorError,
} from './ai.types';
import { anthropicOutput, readAnthropicStream } from './anthropic-stream';
import { readChatCompletionStream } from './chat-completion-stream';
import { MIN_REMAINING_MS, ModelGateway, type ModelRunRecord } from './model-gateway';
import type { ModelRunRecorder } from './model-gateway';
import type { ModelTierConfig } from './model-tier-config';
import {
  anthropicAssistantBlocks,
  anthropicToolResult,
  anthropicTools,
  chatCompletionsToolFields,
  chatCompletionsTools,
  hasToolMarkup,
  reasoningFrom,
  reasoningText,
  toolCallsFrom,
} from './tool-wire';
import {
  AnthropicVendor,
  classifyStatus,
  DeepSeekVendor,
  GeminiVendor,
  OpenAiVendor,
} from './vendors';

const encoder = new TextEncoder();
const sse = (...payloads: unknown[]) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (const payload of payloads) {
        const data = typeof payload === 'string' ? payload : JSON.stringify(payload);
        controller.enqueue(encoder.encode(`data: ${data}\n\n`));
      }
      controller.close();
    },
  });

const waterTool = {
  name: 'registrar_agua',
  description: 'Registra água.',
  parameters: { type: 'object', properties: { ml: { type: 'number' } } },
};

const base: VendorRequest = {
  model: 'm',
  system: 's',
  messages: [{ role: 'user', content: 'oi' }],
  maxOutputTokens: 100,
  temperature: 0,
  json: false,
};

const loopMessages: GatewayMessage[] = [
  { role: 'user', content: 'bebi 500 ml' },
  {
    role: 'assistant',
    content: '',
    reasoning: [{ kind: 'text', text: 'vou registrar', signature: 'sig' }],
    toolCalls: [{ id: 'c1', name: 'registrar_agua', arguments: '{"ml":500}' }],
  },
  { role: 'tool', toolCallId: 'c1', content: '{"status":"DONE"}' },
];

afterEach(() => {
  vi.unstubAllGlobals();
});

function replying(body: unknown) {
  const fetchMock = vi.fn(async () =>
    body instanceof ReadableStream
      ? new Response(body, { status: 200 })
      : new Response(JSON.stringify(body), { status: 200 }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function sentBody(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const init = fetchMock.mock.calls[0]?.[1] as { body: string };
  return JSON.parse(init.body) as Record<string, unknown>;
}

describe('comando de ferramenta escrito no texto', () => {
  it.each([
    ['<｜｜DSML｜｜ calls>', true],
    ['<｜tool▁calls▁begin｜>', true],
    ['</｜DSML｜parameter>', true],
    ['<function_calls><invoke name="x">', true],
    ['<|im_start|>', true],
    ['Descanso < 2 min e carga > 20 kg.', false],
    ['Faça 3 invocações do agachamento', false],
  ])('%s', (text, expected) => {
    expect(hasToolMarkup(text)).toBe(expected);
  });
});

describe('leitura de chamadas de ferramenta em fluxo', () => {
  it('chat completions junta os pedaços de cada chamada pelo índice, na ordem do índice', async () => {
    const result = await readChatCompletionStream(
      sse(
        {
          choices: [
            { delta: { tool_calls: [{ index: 1, id: 'b', function: { name: 'mover' } }] } },
          ],
        },
        {
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, id: 'a', function: { name: 'reg', arguments: '{"ml"' } }],
              },
            },
          ],
        },
        { choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: ':500}' } }] } }] },
        { choices: [{ delta: { tool_calls: [{ function: { arguments: '{}' } }] } }] },
        '[DONE]',
      ),
    );
    expect(result.toolCalls).toEqual([
      { id: 'a', name: 'reg', arguments: '{"ml":500}' },
      { id: 'b', name: 'mover', arguments: '' },
      { id: '', name: '', arguments: '{}' },
    ]);
    expect(result.reasoning).toBeUndefined();
  });

  it('Anthropic junta raciocínio com assinatura, raciocínio oculto, texto e chamada em pedaços', async () => {
    const result = await readAnthropicStream(
      sse(
        { type: 'message_start', message: { usage: { input_tokens: 10 } } },
        {
          type: 'content_block_start',
          index: 0,
          content_block: { type: 'thinking', thinking: '' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'pen' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'so' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'signature_delta', signature: 'x' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'signature_delta', signature: 'y' },
        },
        {
          type: 'content_block_start',
          index: 1,
          content_block: { type: 'redacted_thinking', data: 'zz' },
        },
        { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Anotei' } },
        { type: 'content_block_delta', index: 2, delta: { type: 'text_delta' } },
        {
          type: 'content_block_start',
          index: 3,
          content_block: { type: 'tool_use', id: 't1', name: 'reg', input: {} },
        },
        {
          type: 'content_block_delta',
          index: 3,
          delta: { type: 'input_json_delta', partial_json: '{"ml":' },
        },
        {
          type: 'content_block_delta',
          index: 3,
          delta: { type: 'input_json_delta', partial_json: '500}' },
        },
        { type: 'content_block_delta', index: 3, delta: { type: 'input_json_delta' } },
        {
          type: 'content_block_start',
          index: 4,
          content_block: { type: 'tool_use', id: 't2', name: 'nada', input: {} },
        },
        { type: 'content_block_delta', index: 5, delta: { type: 'text_delta', text: '!' } },
        { type: 'content_block_delta', index: 6, delta: { type: 'thinking_delta' } },
        { type: 'content_block_delta', index: 6, delta: { type: 'signature_delta' } },
        { type: 'message_delta', usage: { output_tokens: 5 } },
        { type: 'message_stop' },
      ),
    );
    expect(result).toEqual({
      text: 'Anotei!',
      reasoning: [
        { kind: 'text', text: 'penso', signature: 'xy' },
        { kind: 'redacted', data: 'zz' },
      ],
      toolCalls: [
        { id: 't1', name: 'reg', arguments: '{"ml":500}' },
        { id: 't2', name: 'nada', arguments: '{}' },
      ],
      usage: { input_tokens: 10, output_tokens: 5 },
    });
  });

  it('bloco da Anthropic sem campos vira valores vazios', () => {
    expect(
      anthropicOutput([
        { type: 'thinking' },
        { type: 'redacted_thinking' },
        { type: 'tool_use' },
        { type: 'text' },
      ]),
    ).toEqual({
      text: '',
      reasoning: [
        { kind: 'text', text: '' },
        { kind: 'redacted', data: '' },
      ],
      toolCalls: [{ id: '', name: '', arguments: '{}' }],
    });
  });
});

describe('formato das ferramentas por fornecedor', () => {
  it('sem ferramentas, nada é acrescentado ao pedido', () => {
    expect(chatCompletionsTools(base)).toEqual({});
    expect(anthropicTools(base)).toEqual({});
    expect(toolCallsFrom(undefined)).toBeUndefined();
    expect(toolCallsFrom([])).toBeUndefined();
    expect(reasoningFrom('')).toBeUndefined();
    expect(reasoningText(undefined)).toBe('');
  });

  it('ferramentas viram funções no chat completions e input_schema na Anthropic, com escolha padrão automática', () => {
    expect(chatCompletionsTools({ ...base, tools: [waterTool] })).toEqual({
      tools: [{ type: 'function', function: waterTool }],
      tool_choice: 'auto',
    });
    expect(anthropicTools({ ...base, tools: [waterTool], toolChoice: 'none' })).toEqual({
      tools: [
        {
          name: waterTool.name,
          description: waterTool.description,
          input_schema: waterTool.parameters,
        },
      ],
      tool_choice: { type: 'none' },
    });
  });

  it('mensagens do laço levam chamadas, id do resultado e raciocínio só quando pedido', () => {
    const [, assistant, tool] = loopMessages as [GatewayMessage, GatewayMessage, GatewayMessage];
    expect(chatCompletionsToolFields(tool, true)).toEqual({ tool_call_id: 'c1' });
    expect(chatCompletionsToolFields(assistant, true)).toEqual({
      tool_calls: [
        {
          id: 'c1',
          type: 'function',
          function: { name: 'registrar_agua', arguments: '{"ml":500}' },
        },
      ],
      reasoning_content: 'vou registrar',
    });
    expect(chatCompletionsToolFields(assistant, false)).not.toHaveProperty('reasoning_content');
    expect(chatCompletionsToolFields({ role: 'user', content: 'oi' }, true)).toEqual({});
    expect(
      reasoningText([
        { kind: 'redacted', data: 'x' },
        { kind: 'text', text: 'a' },
      ]),
    ).toBe('a');
  });

  it('Anthropic recebe raciocínio, texto e chamadas em blocos; argumento inválido vira objeto vazio', () => {
    expect(
      anthropicAssistantBlocks(
        {
          role: 'assistant',
          content: '',
          reasoning: [
            { kind: 'text', text: 'p' },
            { kind: 'redacted', data: 'r' },
          ],
          toolCalls: [
            { id: 'a', name: 'x', arguments: 'não é json' },
            { id: 'b', name: 'y', arguments: '' },
          ],
        },
        [{ type: 'text', text: 'oi' }],
      ),
    ).toEqual([
      { type: 'thinking', thinking: 'p' },
      { type: 'redacted_thinking', data: 'r' },
      { type: 'text', text: 'oi' },
      { type: 'tool_use', id: 'a', name: 'x', input: {} },
      { type: 'tool_use', id: 'b', name: 'y', input: {} },
    ]);
    expect(anthropicAssistantBlocks({ role: 'assistant', content: '' }, [])).toEqual([]);
    expect(
      anthropicToolResult({
        role: 'tool',
        toolCallId: 'c',
        content: [{ type: 'text', text: 'x' }],
      }),
    ).toEqual({ type: 'tool_result', tool_use_id: 'c', content: '' });
  });

  it('chamadas sem campos viram valores vazios', () => {
    expect(toolCallsFrom([{}])).toEqual([{ id: '', name: '', arguments: '' }]);
  });
});

describe('adaptadores com ferramentas', () => {
  it('OpenAI manda as ferramentas e devolve as chamadas', async () => {
    const fetchMock = replying({
      choices: [
        {
          message: {
            content: null,
            tool_calls: [{ id: 'c1', function: { name: 'reg', arguments: '{}' } }],
          },
        },
      ],
    });
    const result = await new OpenAiVendor('k', true).complete(
      { ...base, tools: [waterTool], toolChoice: 'auto', messages: loopMessages },
      new AbortController().signal,
    );
    const body = sentBody(fetchMock);
    expect(body.tools).toEqual([{ type: 'function', function: waterTool }]);
    expect(body.tool_choice).toBe('auto');
    const messages = body.messages as Record<string, unknown>[];
    expect(messages[2]).not.toHaveProperty('reasoning_content');
    expect(messages[3]).toEqual({ role: 'tool', content: '{"status":"DONE"}', tool_call_id: 'c1' });
    expect(result.text).toBe('');
    expect(result.toolCalls).toEqual([{ id: 'c1', name: 'reg', arguments: '{}' }]);
  });

  it('cada fornecedor diz com quais modelos aceita ferramentas', () => {
    const openai = new OpenAiVendor('k', true);
    expect(openai.supportsTools('gpt-4.1-mini')).toBe(true);
    expect(openai.supportsTools('gpt-6.1-sol')).toBe(false);
    expect(new DeepSeekVendor('k', true).supportsTools('deepseek-v4-pro')).toBe(true);
    const gemini: ModelVendorClient = new GeminiVendor('k');
    expect(gemini.supportsTools).toBeUndefined();
  });

  it('DeepSeek sem raciocínio devolve chamadas e manda o raciocínio do laço de volta', async () => {
    const fetchMock = replying({
      choices: [
        {
          message: {
            content: 'ok',
            reasoning_content: 'r',
            tool_calls: [{ id: 'c2', function: { name: 'reg', arguments: '{}' } }],
          },
        },
      ],
      usage: { prompt_tokens: 10, completion_tokens: 2 },
    });
    const result = await new DeepSeekVendor('k', true).complete(
      { ...base, tools: [waterTool], messages: loopMessages },
      new AbortController().signal,
    );
    const messages = sentBody(fetchMock).messages as Record<string, unknown>[];
    expect(messages[2]).toMatchObject({ role: 'assistant', reasoning_content: 'vou registrar' });
    expect(result).toMatchObject({
      text: 'ok',
      reasoning: [{ kind: 'text', text: 'r' }],
      toolCalls: [{ id: 'c2', name: 'reg', arguments: '{}' }],
    });
  });

  it('DeepSeek com raciocínio junta as chamadas do fluxo', async () => {
    replying(
      sse(
        { choices: [{ delta: { reasoning_content: 'r' } }] },
        {
          choices: [
            {
              delta: {
                tool_calls: [{ index: 0, id: 'c', function: { name: 'reg', arguments: '{}' } }],
              },
            },
          ],
        },
        '[DONE]',
      ),
    );
    const result = await new DeepSeekVendor('k', true).complete(
      { ...base, reasoningEffort: 'high', tools: [waterTool] },
      new AbortController().signal,
    );
    expect(result.toolCalls).toEqual([{ id: 'c', name: 'reg', arguments: '{}' }]);
  });

  it('Anthropic agrupa resultados seguidos numa mensagem do aluno e lê blocos sem fluxo', async () => {
    const fetchMock = replying({
      content: [
        { type: 'thinking', thinking: 'p', signature: 's' },
        { type: 'tool_use', id: 't', name: 'reg', input: { ml: 1 } },
      ],
      usage: { input_tokens: 1, output_tokens: 1 },
    });
    const result = await new AnthropicVendor('k', true).complete(
      {
        ...base,
        tools: [waterTool],
        messages: [
          ...loopMessages,
          { role: 'tool', toolCallId: 'c9', content: 'x' },
          {
            role: 'assistant',
            content: [{ type: 'text', text: 'parte' }],
            toolCalls: [{ id: 'c3', name: 'reg', arguments: '{}' }],
          },
          { role: 'tool', toolCallId: 'c3', content: 'y' },
        ],
      },
      new AbortController().signal,
    );
    const body = sentBody(fetchMock);
    expect(body.tool_choice).toEqual({ type: 'auto' });
    expect(body.messages).toEqual([
      { role: 'user', content: 'bebi 500 ml' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'vou registrar', signature: 'sig' },
          { type: 'tool_use', id: 'c1', name: 'registrar_agua', input: { ml: 500 } },
        ],
      },
      {
        role: 'user',
        content: [
          { type: 'tool_result', tool_use_id: 'c1', content: '{"status":"DONE"}' },
          { type: 'tool_result', tool_use_id: 'c9', content: 'x' },
        ],
      },
      {
        role: 'assistant',
        content: [
          { type: 'text', text: 'parte' },
          { type: 'tool_use', id: 'c3', name: 'reg', input: {} },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'c3', content: 'y' }] },
    ]);
    expect(result).toMatchObject({
      text: '',
      reasoning: [{ kind: 'text', text: 'p', signature: 's' }],
      toolCalls: [{ id: 't', name: 'reg', arguments: '{"ml":1}' }],
    });
  });

  it('Anthropic com texto do assistente em string vira bloco de texto', async () => {
    const fetchMock = replying({ content: [], usage: {} });
    await new AnthropicVendor('k', true).complete(
      {
        ...base,
        messages: [
          {
            role: 'assistant',
            content: 'texto',
            toolCalls: [{ id: 'a', name: 'b', arguments: '{}' }],
          },
        ],
      },
      new AbortController().signal,
    );
    expect((sentBody(fetchMock).messages as unknown[])[0]).toEqual({
      role: 'assistant',
      content: [
        { type: 'text', text: 'texto' },
        { type: 'tool_use', id: 'a', name: 'b', input: {} },
      ],
    });
  });

  it('erro do pedido guarda só o tipo do erro, nunca o corpo', () => {
    expect(
      classifyStatus(
        'OPENAI',
        400,
        '{"error":{"type":"invalid_request_error","message":"dor no joelho"}}',
      ).message,
    ).toBe('[OPENAI] 400: invalid_request_error');
    expect(classifyStatus('DEEPSEEK', 400, '{"error":{"code":"bad_args"}}').message).toBe(
      '[DEEPSEEK] 400: bad_args',
    );
    expect(classifyStatus('DEEPSEEK', 422, '{"error":{"type":"tem espaço e dado"}}').message).toBe(
      '[DEEPSEEK] 422: erro do cliente',
    );
    expect(classifyStatus('DEEPSEEK', 422, 'corpo cru com dado').message).toBe(
      '[DEEPSEEK] 422: erro do cliente',
    );
  });
});

class ToolVendor implements ModelVendorClient {
  readonly calls: VendorRequest[] = [];
  constructor(
    readonly vendor: ModelVendor,
    private readonly acceptsTools: boolean,
    private readonly outcome: () => VendorResult | Error,
  ) {}
  supportsTools() {
    return this.acceptsTools;
  }
  hasCredentials() {
    return true;
  }
  canProcess() {
    return true;
  }
  async complete(request: VendorRequest): Promise<VendorResult> {
    this.calls.push(request);
    const outcome = this.outcome();
    if (outcome instanceof Error) throw outcome;
    return outcome;
  }
}

const route = (vendor: ModelVendor): TierRoute => ({
  vendor,
  model: `${vendor.toLowerCase()}-m`,
  maxOutputTokens: 100,
  timeoutMs: 10_000,
  temperature: 0,
  vision: false,
});

function gatewayWith(vendors: ToolVendor[]) {
  const runs: ModelRunRecord[] = [];
  const recorder = {
    record: vi.fn(async (run: ModelRunRecord) => {
      runs.push(run);
      return `run-${runs.length}`;
    }),
  } as unknown as ModelRunRecorder;
  const tiers = {
    routesFor: vi.fn(async () => vendors.map((vendor) => route(vendor.vendor))),
  } as unknown as ModelTierConfig;
  const config = { llm: { usdBrlRate: 5 } } as unknown as AppConfigService;
  const logger = { setContext: vi.fn(), debug: vi.fn(), warn: vi.fn() };
  return { gateway: new ModelGateway(vendors, tiers, recorder, config, logger as never), runs };
}

const toolRequest: GatewayRequest = {
  tier: 'STANDARD',
  taskId: 'conversation.agent',
  promptVersion: 'v',
  userId: null,
  system: 'sys',
  messages: [
    ...loopMessages.slice(0, 2),
    { role: 'tool', toolCallId: 'c1', content: 'ligue para +5511988887777' },
  ],
  json: false,
  tools: [waterTool],
  trace: { loopId: 'loop-1', step: 2, forcedFinal: true },
  routeReason: 'padrão',
};

describe('gateway com ferramentas', () => {
  it('pula fornecedor sem ferramentas, passa chamadas e raciocínio intactos e filtra o resultado da ferramenta', async () => {
    const gemini = new ToolVendor('GEMINI', false, () => new Error('não devia ser chamado'));
    const deepseek = new ToolVendor('DEEPSEEK', true, () => ({
      text: '',
      usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
      toolCalls: [{ id: 'n', name: 'registrar_agua', arguments: '{}' }],
      reasoning: [{ kind: 'text', text: 'r' }],
    }));
    const { gateway, runs } = gatewayWith([gemini, deepseek]);

    const result = await gateway.complete(toolRequest);

    expect(gemini.calls).toHaveLength(0);
    const sent = deepseek.calls[0] as VendorRequest;
    expect(sent.tools).toEqual([waterTool]);
    expect(sent.toolChoice).toBe('auto');
    expect(sent.messages[1]).toEqual(loopMessages[1]);
    expect(sent.messages[2]?.content).not.toContain('988887777');
    expect(sent.messages[2]?.toolCallId).toBe('c1');
    expect(result.toolCalls).toEqual([{ id: 'n', name: 'registrar_agua', arguments: '{}' }]);
    expect(result.reasoning).toEqual([{ kind: 'text', text: 'r' }]);
    expect(runs[0]?.inputSnapshot).toMatchObject({
      tools: 'registrar_agua',
      toolChoice: 'auto',
      loopId: 'loop-1',
      step: 2,
      forcedFinal: 1,
      routeReason: 'padrão',
    });
    expect(JSON.stringify(runs[0]?.inputSnapshot)).not.toContain('vou registrar');
    expect(JSON.stringify(runs[0]?.inputSnapshot)).not.toContain('{"ml":500}');
  });

  it('o snapshot muda entre passos com chamadas diferentes e sem trace não leva as chaves do laço', async () => {
    const vendor = new ToolVendor('OPENAI', true, () => ({
      text: 'ok',
      usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
    }));
    const { gateway, runs } = gatewayWith([vendor]);
    const { trace: _trace, ...untraced } = toolRequest;
    await gateway.complete({ ...untraced, toolChoice: 'none' });
    await gateway.complete({
      ...untraced,
      messages: [
        loopMessages[0] as GatewayMessage,
        {
          role: 'assistant',
          content: '',
          toolCalls: [{ id: 'outra', name: 'registrar_agua', arguments: '{}' }],
        },
      ],
    });
    expect(runs[0]?.inputSnapshot).not.toHaveProperty('loopId');
    expect(runs[0]?.inputSnapshot.toolChoice).toBe('none');
    expect(runs[0]?.inputSnapshot.messagesSha256).not.toBe(runs[1]?.inputSnapshot.messagesSha256);
    expect(vendor.calls[0]?.toolChoice).toBe('none');
    const { tools: _tools, ...plain } = untraced;
    await gateway.complete({ ...plain, routeOverride: route('OPENAI') });
    expect(runs[2]?.inputSnapshot).not.toHaveProperty('tools');
    expect(vendor.calls[2]).not.toHaveProperty('tools');
  });

  it('chamada de correção fica marcada no registro, e a comum não', async () => {
    const vendor = new ToolVendor('OPENAI', true, () => ({
      text: 'ok',
      usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
    }));
    const { gateway, runs } = gatewayWith([vendor]);
    await gateway.complete(toolRequest);
    await gateway.complete({ ...toolRequest, correction: true });
    expect(runs[0]?.inputSnapshot).not.toHaveProperty('correction');
    expect(runs[1]?.inputSnapshot.correction).toBe(1);
  });

  it('trace sem motivo de rota não grava o motivo', async () => {
    const vendor = new ToolVendor('OPENAI', true, () => ({
      text: 'ok',
      usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 },
    }));
    const { gateway, runs } = gatewayWith([vendor]);
    await gateway.complete({
      ...toolRequest,
      routeReason: undefined,
      trace: { loopId: 'l', step: 1, forcedFinal: false },
    });
    expect(runs[0]?.inputSnapshot).toMatchObject({ loopId: 'l', step: 1, forcedFinal: 0 });
    expect(runs[0]?.inputSnapshot).not.toHaveProperty('routeReason');
  });

  it('sem tempo restante, nenhuma rota é tentada e a falha é registrada', async () => {
    const vendor = new ToolVendor('OPENAI', true, () => new Error('não devia ser chamado'));
    const { gateway, runs } = gatewayWith([vendor]);
    await expect(
      gateway.complete({ ...toolRequest, deadline: Date.now() + MIN_REMAINING_MS - 1 }),
    ).rejects.toBeInstanceOf(TierUnavailableError);
    expect(vendor.calls).toHaveLength(0);
    expect(runs[0]?.status).toBe('FAILED');
  });

  it('perto do prazo, erro transitório não é repetido', async () => {
    const vendor = new ToolVendor(
      'OPENAI',
      true,
      () => new VendorError('TRANSIENT', 'OPENAI', 'rede'),
    );
    const { gateway } = gatewayWith([vendor]);
    await expect(
      gateway.complete({ ...toolRequest, deadline: Date.now() + MIN_REMAINING_MS + 50 }),
    ).rejects.toBeInstanceOf(TierUnavailableError);
    expect(vendor.calls).toHaveLength(1);
  });

  it('a chamada é cortada no menor entre o tempo da rota e o prazo da mensagem', async () => {
    const hanging: ModelVendorClient = {
      vendor: 'OPENAI',
      supportsTools: () => true,
      hasCredentials: () => true,
      canProcess: () => true,
      complete: (_request, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () =>
            reject(new VendorError('TIMEOUT', 'OPENAI', 'timeout')),
          );
        }),
    };
    const { gateway } = gatewayWith([hanging as ToolVendor]);
    const started = Date.now();
    await expect(
      gateway.complete({
        ...toolRequest,
        deadline: Date.now() + 60_000,
        routeOverride: { ...route('OPENAI'), timeoutMs: 20 },
      }),
    ).rejects.toBeInstanceOf(TierUnavailableError);
    expect(Date.now() - started).toBeLessThan(2_000);
    await expect(gateway.routesFor('STANDARD')).resolves.toEqual([route('OPENAI')]);
  });

  it('com folga no prazo, erro transitório é repetido uma vez', async () => {
    let call = 0;
    const vendor = new ToolVendor('OPENAI', true, () =>
      ++call === 1
        ? new VendorError('TRANSIENT', 'OPENAI', 'rede')
        : { text: 'ok', usage: { tokensInput: 1, tokensCached: 0, tokensOutput: 1 } },
    );
    const { gateway } = gatewayWith([vendor]);
    await expect(
      gateway.complete({ ...toolRequest, deadline: Date.now() + 60_000 }),
    ).resolves.toMatchObject({ text: 'ok' });
    expect(vendor.calls).toHaveLength(2);
  });
});
