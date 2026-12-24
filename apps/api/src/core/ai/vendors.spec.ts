import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  AnthropicVendor,
  classifyStatus,
  DeepSeekVendor,
  GeminiVendor,
  OpenAiVendor,
} from './vendors';
import { VendorError } from './ai.types';

describe('classifyStatus', () => {
  it('conta sem saldo na Anthropic (400) faz failover em vez de abortar', () => {
    const body =
      '{"error":{"message":"Your credit balance is too low to access the Anthropic API."}}';
    expect(classifyStatus('ANTHROPIC', 400, body).kind).toBe('AUTH');
  });

  it('429 por saldo esgotado é falha da conta; 429 comum segue sendo limite de ritmo', () => {
    expect(classifyStatus('OPENAI', 429, '{"error":{"code":"insufficient_quota"}}').kind).toBe(
      'AUTH',
    );
    expect(classifyStatus('OPENAI', 429, '{"error":{"code":"rate_limit_exceeded"}}').kind).toBe(
      'RATE_LIMIT',
    );
  });

  it('400 comum continua sendo erro do pedido', () => {
    expect(classifyStatus('OPENAI', 400, '{"error":{"message":"invalid schema"}}').kind).toBe(
      'CLIENT',
    );
  });

  it('classifica os demais status', () => {
    expect(classifyStatus('OPENAI', 429, '').kind).toBe('RATE_LIMIT');
    expect(classifyStatus('DEEPSEEK', 402, '').kind).toBe('AUTH');
    expect(classifyStatus('OPENAI', 503, '').kind).toBe('SERVER');
  });
});

describe('PDF no corpo do pedido', () => {
  const pdf = {
    type: 'document' as const,
    mediaType: 'application/pdf' as const,
    base64: 'JVBERi0=',
    fileName: 'exame.pdf',
  };
  const request = (model: string) => ({
    model,
    system: 's',
    messages: [{ role: 'user' as const, content: [{ type: 'text' as const, text: 't' }, pdf] }],
    maxOutputTokens: 10,
    temperature: 0,
    json: true,
  });

  async function bodyOf(
    vendor: OpenAiVendor | AnthropicVendor,
    model: string,
  ): Promise<Record<string, unknown>> {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ choices: [], content: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await vendor.complete(request(model), new AbortController().signal);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as { messages?: unknown[]; temperature?: number };
    vi.unstubAllGlobals();
    return body;
  }

  it('envia PDF nos formatos de cada fornecedor e omite temperature nos modelos de raciocínio', async () => {
    const openAi = await bodyOf(new OpenAiVendor('k', true), 'gpt-6.1-sol');
    expect(openAi.temperature).toBeUndefined();
    expect(JSON.stringify(openAi.messages)).toContain(
      '"type":"file","file":{"filename":"exame.pdf","file_data":"data:application/pdf;base64,JVBERi0="}',
    );

    const anthropic = await bodyOf(new AnthropicVendor('k', true), 'claude-sonnet-5-5');
    expect(anthropic.temperature).toBeUndefined();
    expect(JSON.stringify(anthropic.messages)).toContain(
      '"type":"document","source":{"type":"base64","media_type":"application/pdf","data":"JVBERi0="}',
    );
  });

  it('mantém temperature nos modelos que aceitam esse parâmetro', async () => {
    expect((await bodyOf(new OpenAiVendor('k', true), 'gpt-4.1')).temperature).toBe(0);
    expect((await bodyOf(new AnthropicVendor('k', true), 'claude-sonnet-4-5')).temperature).toBe(0);
  });
});

describe('mensagem com várias partes de texto', () => {
  const request = {
    model: 'm',
    system: 's',
    messages: [
      {
        role: 'user' as const,
        content: [
          { type: 'text' as const, text: 'ficha', cache: true },
          { type: 'text' as const, text: 'pergunta' },
        ],
      },
    ],
    maxOutputTokens: 10,
    temperature: 0,
    json: false,
  };

  async function messagesSent(vendor: DeepSeekVendor | AnthropicVendor, model: string) {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ choices: [], content: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await vendor.complete({ ...request, model }, new AbortController().signal);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as { messages: unknown[] };
    vi.unstubAllGlobals();
    return body.messages;
  }

  it('no formato de chat, só texto vira uma string, com o mesmo começo para o cache por prefixo', async () => {
    const messages = await messagesSent(new DeepSeekVendor('k', true), 'deepseek-v4-flash');
    expect(messages.at(-1)).toEqual({ role: 'user', content: 'ficha\n\npergunta' });
  });

  it('no formato de chat, texto com imagem segue em partes, com a imagem como endereço de dados', async () => {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await new OpenAiVendor('k', true).complete(
      {
        ...request,
        model: 'gpt-4.1',
        messages: [
          {
            role: 'user',
            content: [
              { type: 'text', text: 'prato' },
              { type: 'image', mediaType: 'image/png', base64: 'AAAA' },
            ],
          },
        ],
      },
      new AbortController().signal,
    );
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as { messages: unknown[] };
    vi.unstubAllGlobals();
    expect(body.messages.at(-1)).toEqual({
      role: 'user',
      content: [
        { type: 'text', text: 'prato' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,AAAA' } },
      ],
    });
  });

  it('na Anthropic, a parte marcada leva o ponto de cache', async () => {
    const messages = await messagesSent(new AnthropicVendor('k', true), 'claude-sonnet-5-5');
    expect(messages).toEqual([
      {
        role: 'user',
        content: [
          { type: 'text', text: 'ficha', cache_control: { type: 'ephemeral' } },
          { type: 'text', text: 'pergunta' },
        ],
      },
    ]);
  });
});

describe('DeepSeek: raciocínio (thinking)', () => {
  async function deepSeekBody(reasoningEffort?: 'low' | 'high' | 'max') {
    const fetchMock = vi.fn(
      async () => new Response(JSON.stringify({ choices: [] }), { status: 200 }),
    );
    vi.stubGlobal('fetch', fetchMock);
    await new DeepSeekVendor('k', true).complete(
      {
        model: 'deepseek-v4-pro',
        system: 's',
        messages: [{ role: 'user', content: 't' }],
        maxOutputTokens: 48_000,
        temperature: 0.3,
        json: true,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      },
      new AbortController().signal,
    );
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    vi.unstubAllGlobals();
    return body;
  }

  it('desligado por padrão, com temperature', async () => {
    const body = await deepSeekBody();
    expect(body.thinking).toEqual({ type: 'disabled' });
    expect(body.temperature).toBe(0.3);
    expect(body.reasoning_effort).toBeUndefined();
  });

  it('com esforço: liga o thinking, manda o esforço e omite temperature', async () => {
    const body = await deepSeekBody('high');
    expect(body.thinking).toEqual({ type: 'enabled' });
    expect(body.reasoning_effort).toBe('high');
    expect(body.temperature).toBeUndefined();
    expect(body.max_tokens).toBe(48_000);
    expect(body.response_format).toEqual({ type: 'json_object' });
  });
});

describe('GeminiVendor', () => {
  const request = {
    model: 'gemini-3.8-flash',
    system: 'regras',
    messages: [
      { role: 'user' as const, content: 'oi' },
      { role: 'assistant' as const, content: 'olá' },
    ],
    maxOutputTokens: 100,
    temperature: 0.7,
    json: true,
  };

  it('nunca aceita dado de saúde, com ou sem chave', () => {
    const vendor = new GeminiVendor(() => 'AIza-test');
    expect(vendor.canProcess('HEALTH')).toBe(false);
    expect(vendor.canProcess('NON_HEALTH')).toBe(true);
  });

  it('manda sistema e conversa no formato do Gemini, sem temperature, e ignora o raciocínio', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            candidates: [
              { content: { parts: [{ text: 'pensando', thought: true }, { text: '{"ok":1}' }] } },
            ],
            usageMetadata: {
              promptTokenCount: 50,
              candidatesTokenCount: 10,
              thoughtsTokenCount: 30,
            },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await new GeminiVendor(() => 'AIza-test').complete(
      request,
      new AbortController().signal,
    );
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(url).toContain('/models/gemini-3.8-flash:generateContent');
    expect((init.headers as Record<string, string>)['x-goog-api-key']).toBe('AIza-test');
    expect(body.systemInstruction).toEqual({ parts: [{ text: 'regras' }] });
    expect(body.contents).toEqual([
      { role: 'user', parts: [{ text: 'oi' }] },
      { role: 'model', parts: [{ text: 'olá' }] },
    ]);
    expect(body.generationConfig).toEqual({
      maxOutputTokens: 100,
      responseMimeType: 'application/json',
    });
    expect(result.text).toBe('{"ok":1}');
    expect(result.usage.tokensOutput).toBe(40);
    vi.unstubAllGlobals();
  });

  it('sem chave: NO_CREDENTIALS; modelo com nome estranho: recusado sem chamar a rede', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      new GeminiVendor(() => undefined).complete(request, new AbortController().signal),
    ).rejects.toMatchObject({ kind: 'NO_CREDENTIALS' });
    await expect(
      new GeminiVendor(() => 'AIza-test').complete(
        { ...request, model: '../../outro' },
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({ kind: 'CLIENT' });
    expect(fetchMock).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('cota gratuita esgotada vira falha de conta (sem insistir)', () => {
    expect(
      classifyStatus('GEMINI', 429, '{"error":{"message":"You exceeded your current quota"}}').kind,
    ).toBe('AUTH');
  });
});

describe('DeepSeek: resposta em fluxo quando o raciocínio está ligado', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const request = (reasoningEffort?: 'high', json = true) => ({
    model: 'deepseek-v4-pro',
    system: 's',
    messages: [{ role: 'user' as const, content: 't' }],
    maxOutputTokens: 48_000,
    temperature: 0.3,
    json,
    ...(reasoningEffort ? { reasoningEffort } : {}),
  });

  const sse = (...events: string[]) =>
    new Response(events.map((e) => `${e}\n\n`).join(''), { status: 200 });

  const complete = (reasoningEffort?: 'high', json = true) =>
    new DeepSeekVendor('k', true).complete(
      request(reasoningEffort, json),
      new AbortController().signal,
    );

  const failure = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (error) {
      return error as VendorError;
    }
    throw new Error('esperava falha');
  };

  it('pede em fluxo, junta o texto e calcula o uso', async () => {
    const fetchMock = vi.fn(async () =>
      sse(
        `data: ${JSON.stringify({ choices: [{ delta: { reasoning_content: 'r' } }] })}`,
        `data: ${JSON.stringify({ choices: [{ delta: { content: '{"a":1}' } }] })}`,
        `data: ${JSON.stringify({ choices: [], usage: { prompt_cache_hit_tokens: 30, prompt_cache_miss_tokens: 70, completion_tokens: 12 } })}`,
        'data: [DONE]',
      ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await complete('high');
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(body.stream).toBe(true);
    expect(body.stream_options).toEqual({ include_usage: true });
    expect(result).toEqual({
      text: '{"a":1}',
      reasoning: [{ kind: 'text', text: 'r' }],
      usage: { tokensInput: 70, tokensCached: 30, tokensOutput: 12 },
    });
  });

  it('sem raciocínio, segue pedindo a resposta inteira de uma vez', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            choices: [{ message: { content: 'ok' } }],
            usage: { prompt_tokens: 100, prompt_cache_hit_tokens: 40, completion_tokens: 5 },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);
    const result = await complete(undefined, false);
    const body = JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;
    expect(body.stream).toBeUndefined();
    expect(body.response_format).toBeUndefined();
    expect(result).toEqual({
      text: 'ok',
      usage: { tokensInput: 60, tokensCached: 40, tokensOutput: 5 },
    });
  });

  it('conexão cortada no meio da resposta vira falha temporária do fornecedor', async () => {
    const cut = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('data: {"choices":[]}\n\n'));
        controller.error(new TypeError('terminated'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(cut, { status: 200 })),
    );
    const error = await failure(complete('high'));
    expect(error).toBeInstanceOf(VendorError);
    expect(error.kind).toBe('TRANSIENT');
  });

  it('corpo inválido na resposta inteira também vira falha temporária', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{quebrado', { status: 200 })),
    );
    expect((await failure(complete())).kind).toBe('TRANSIENT');
  });

  it('tempo esgotado durante a leitura vira timeout', async () => {
    const aborted = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.error(new DOMException('cancelado', 'AbortError'));
      },
    });
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(aborted, { status: 200 })),
    );
    expect((await failure(complete('high'))).kind).toBe('TIMEOUT');
  });

  it('resposta sem corpo é erro do servidor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status: 200 })),
    );
    expect((await failure(complete('high'))).kind).toBe('SERVER');
  });

  it('falha de rede e status de erro seguem classificados antes da leitura', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new TypeError('fetch failed');
      }),
    );
    expect((await failure(complete('high'))).kind).toBe('TRANSIENT');
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('fora', { status: 503 })),
    );
    expect((await failure(complete('high'))).kind).toBe('SERVER');
  });
});

describe('Anthropic: raciocínio em fluxo', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const sse = (...events: object[]) =>
    new Response(events.map((e) => `event: x\ndata: ${JSON.stringify(e)}\n\n`).join(''), {
      status: 200,
    });

  const complete = (reasoningEffort?: 'medium') =>
    new AnthropicVendor('k', true).complete(
      {
        model: 'claude-sonnet-5-5',
        system: 's',
        messages: [{ role: 'user', content: 't' }],
        maxOutputTokens: 48_000,
        temperature: 0.3,
        json: true,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      },
      new AbortController().signal,
    );

  const sentBody = (fetchMock: ReturnType<typeof vi.fn>) =>
    JSON.parse(
      String((fetchMock.mock.calls[0] as unknown as [string, RequestInit])[1].body),
    ) as Record<string, unknown>;

  it('com esforço pede em fluxo, devolve o raciocínio com a assinatura à parte do texto e soma o uso', async () => {
    const fetchMock = vi.fn(async () =>
      sse(
        {
          type: 'message_start',
          message: {
            usage: {
              input_tokens: 900,
              cache_creation_input_tokens: 300,
              cache_read_input_tokens: 100,
              output_tokens: 1,
            },
          },
        },
        { type: 'content_block_start', index: 0, content_block: { type: 'thinking' } },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'thinking_delta', thinking: 'pensando' },
        },
        {
          type: 'content_block_delta',
          index: 0,
          delta: { type: 'signature_delta', signature: 'x' },
        },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: '{"ok":' } },
        { type: 'content_block_delta', index: 1, delta: { type: 'text_delta', text: 'true}' } },
        {
          type: 'message_delta',
          delta: { stop_reason: 'end_turn' },
          usage: { output_tokens: 420 },
        },
        { type: 'message_stop' },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(complete('medium')).resolves.toEqual({
      text: '{"ok":true}',
      reasoning: [{ kind: 'text', text: 'pensando', signature: 'x' }],
      usage: { tokensInput: 1_200, tokensCached: 100, tokensOutput: 420, tokensCacheWrite: 300 },
    });
    const body = sentBody(fetchMock);
    expect(body.stream).toBe(true);
    expect(body.thinking).toEqual({ type: 'adaptive' });
    expect(body.output_config).toEqual({ effort: 'medium' });
    expect(body.temperature).toBeUndefined();
  });

  it('erro no meio do fluxo vira falha temporária do fornecedor', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sse({ type: 'error', error: { type: 'overloaded_error', message: 'cheio' } }),
      ),
    );

    await expect(complete('medium')).rejects.toMatchObject({ kind: 'TRANSIENT' });
  });

  it('erro sem detalhes também vira falha temporária', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => sse({ type: 'error' })),
    );

    await expect(complete('medium')).rejects.toMatchObject({ kind: 'TRANSIENT' });
  });

  it('fluxo que termina sem uso devolve uso zerado', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        sse(
          { type: 'message_start', message: {} },
          { type: 'content_block_delta', delta: { type: 'text_delta' } },
          { type: 'message_delta' },
          { type: 'message_stop' },
        ),
      ),
    );

    await expect(complete('medium')).resolves.toEqual({
      text: '',
      usage: { tokensInput: 0, tokensCached: 0, tokensOutput: 0, tokensCacheWrite: 0 },
    });
  });

  it('sem esforço pede a resposta inteira de uma vez', async () => {
    const fetchMock = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            content: [{ type: 'text', text: 'oi' }],
            usage: { input_tokens: 5, output_tokens: 2 },
          }),
          { status: 200 },
        ),
    );
    vi.stubGlobal('fetch', fetchMock);

    await expect(complete()).resolves.toEqual({
      text: 'oi',
      usage: { tokensInput: 5, tokensCached: 0, tokensOutput: 2, tokensCacheWrite: 0 },
    });
    expect(sentBody(fetchMock).stream).toBeUndefined();
  });
});

describe('resposta cortada pelo limite de tokens', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const json = (body: object) => new Response(JSON.stringify(body), { status: 200 });
  const stream = (...events: object[]) =>
    new Response(events.map((e) => `data: ${JSON.stringify(e)}\n\n`).join(''), { status: 200 });
  const chat = (finish: string) =>
    json({ choices: [{ message: { content: 'meio' }, finish_reason: finish }] });
  const chatStream = (finish: string) =>
    stream({ choices: [{ delta: { content: 'meio' }, finish_reason: finish }] });
  const claude = (stop: string) =>
    json({ content: [{ type: 'text', text: 'meio' }], stop_reason: stop });
  const claudeStream = (stop: string) =>
    stream(
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'meio' } },
      { type: 'message_delta', delta: { stop_reason: stop } },
      { type: 'message_stop' },
    );
  const gemini = (finish: string) =>
    json({ candidates: [{ content: { parts: [{ text: 'meio' }] }, finishReason: finish }] });

  const openAi = new OpenAiVendor('k', true);
  const deepSeek = new DeepSeekVendor('k', true);
  const anthropic = new AnthropicVendor('k', true);

  it.each([
    ['OpenAI', openAi, 'gpt-4.1', undefined, chat, 'length', 'stop'],
    ['DeepSeek', deepSeek, 'deepseek-v4-pro', undefined, chat, 'length', 'stop'],
    ['DeepSeek em fluxo', deepSeek, 'deepseek-v4-pro', 'high', chatStream, 'length', 'stop'],
    ['Anthropic', anthropic, 'claude-sonnet-5-5', undefined, claude, 'max_tokens', 'end_turn'],
    [
      'Anthropic em fluxo',
      anthropic,
      'claude-sonnet-5-5',
      'high',
      claudeStream,
      'max_tokens',
      'end_turn',
    ],
    ['Gemini', new GeminiVendor('k'), 'gemini-3.8-flash', undefined, gemini, 'MAX_TOKENS', 'STOP'],
  ] as const)('%s avisa o corte e não avisa o fim normal', async (...row) => {
    const [, vendor, model, reasoningEffort, reply, cut, normal] = row;
    const finishing = async (reason: string) => {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => reply(reason)),
      );
      return vendor.complete(
        {
          model,
          system: 's',
          messages: [{ role: 'user', content: 't' }],
          maxOutputTokens: 10,
          temperature: 0,
          json: false,
          ...(reasoningEffort ? { reasoningEffort } : {}),
        },
        new AbortController().signal,
      );
    };
    expect(await finishing(cut)).toMatchObject({ text: 'meio', truncated: true });
    expect(await finishing(normal)).not.toHaveProperty('truncated');
  });

  it('resposta sem conteúdo nenhum vira texto vazio, sem aviso de corte', async () => {
    const request = {
      model: 'gemini-3.8-flash',
      system: 's',
      messages: [{ role: 'user' as const, content: 't' }],
      maxOutputTokens: 10,
      temperature: 0,
      json: false,
    };
    for (const vendor of [anthropic, new GeminiVendor('k')]) {
      vi.stubGlobal(
        'fetch',
        vi.fn(async () => json({})),
      );
      const result = await vendor.complete(request, new AbortController().signal);
      expect(result.text).toBe('');
      expect(result).not.toHaveProperty('truncated');
    }
  });
});
