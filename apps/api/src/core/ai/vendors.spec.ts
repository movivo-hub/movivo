import { describe, expect, it, vi } from 'vitest';

import {
  AnthropicVendor,
  classifyStatus,
  DeepSeekVendor,
  GeminiVendor,
  OpenAiVendor,
} from './vendors';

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
