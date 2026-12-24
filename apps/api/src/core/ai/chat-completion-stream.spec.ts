import { describe, expect, it } from 'vitest';

import { readChatCompletionStream } from './chat-completion-stream';

function streamOf(...chunks: (string | Uint8Array)[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(typeof chunk === 'string' ? encoder.encode(chunk) : chunk);
      }
      controller.close();
    },
  });
}

const event = (payload: unknown) => `data: ${JSON.stringify(payload)}\n\n`;
const delta = (content: string | null, extra: Record<string, unknown> = {}) =>
  event({ choices: [{ delta: { content, ...extra } }] });

describe('leitura da resposta em fluxo (chat completions)', () => {
  it('junta o texto dos pedaços, devolve o raciocínio à parte, ignora os sinais de conexão viva e guarda o uso', async () => {
    const usage = { prompt_tokens: 100, completion_tokens: 40, prompt_cache_hit_tokens: 60 };
    const result = await readChatCompletionStream(
      streamOf(
        ': keep-alive\n\n',
        delta(null, { reasoning_content: 'pensando' }),
        delta('{"ok"'),
        delta(':true}'),
        event({ choices: [], usage }),
        'data: [DONE]\n\n',
      ),
    );
    expect(result).toEqual({ content: '{"ok":true}', usage, reasoning: 'pensando' });
  });

  it('linha partida entre pedaços e acento dividido no meio dos bytes', async () => {
    const line = new TextEncoder().encode(delta('ação'));
    const cut = line.indexOf(0xc3) + 1;
    const result = await readChatCompletionStream(
      streamOf(line.slice(0, 9), line.slice(9, cut), line.slice(cut), 'data: [DONE]\n'),
    );
    expect(result).toEqual({ content: 'ação' });
  });

  it('para no [DONE] e ignora o que vier depois', async () => {
    const result = await readChatCompletionStream(
      streamOf(delta('a'), 'data: [DONE]\n\n', delta('b')),
    );
    expect(result.content).toBe('a');
  });

  it('fluxo que termina sem [DONE] e sem quebra de linha final ainda é lido', async () => {
    const result = await readChatCompletionStream(
      streamOf(delta('a'), `data: ${JSON.stringify({ choices: [{ delta: { content: 'b' } }] })}`),
    );
    expect(result).toEqual({ content: 'ab' });
  });

  it('pedaço com JSON inválido falha', async () => {
    await expect(readChatCompletionStream(streamOf('data: {quebrado\n\n'))).rejects.toThrow(
      SyntaxError,
    );
  });
});
