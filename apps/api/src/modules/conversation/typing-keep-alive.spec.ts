import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { TYPING_KEEP_ALIVE_MS, whileTyping } from './typing-keep-alive';

describe('whileTyping', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('renova o indicador a cada intervalo enquanto a resposta não fica pronta', async () => {
    const ping = vi.fn(() => Promise.resolve());
    let finish: (value: string) => void = () => undefined;
    const work = () => new Promise<string>((resolve) => (finish = resolve));

    const pending = whileTyping(work, ping);
    await vi.advanceTimersByTimeAsync(TYPING_KEEP_ALIVE_MS * 3);
    finish('resposta');

    await expect(pending).resolves.toBe('resposta');
    expect(ping).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(TYPING_KEEP_ALIVE_MS * 2);
    expect(ping).toHaveBeenCalledTimes(3);
  });

  it('resposta rápida não renova o indicador', async () => {
    const ping = vi.fn(() => Promise.resolve());

    await expect(whileTyping(() => Promise.resolve(1), ping)).resolves.toBe(1);
    await vi.advanceTimersByTimeAsync(TYPING_KEEP_ALIVE_MS * 2);

    expect(ping).not.toHaveBeenCalled();
  });

  it('falha ao renovar o indicador não derruba a resposta', async () => {
    const ping = vi.fn(() => Promise.reject(new Error('fila fora')));
    let finish: (value: string) => void = () => undefined;
    const work = () => new Promise<string>((resolve) => (finish = resolve));

    const pending = whileTyping(work, ping, 1_000);
    await vi.advanceTimersByTimeAsync(1_000);
    finish('ok');

    await expect(pending).resolves.toBe('ok');
    expect(ping).toHaveBeenCalledTimes(1);
  });

  it('erro da resposta para a renovação e sobe para quem chamou', async () => {
    const ping = vi.fn(() => Promise.resolve());

    await expect(
      whileTyping(() => Promise.reject(new Error('quebrou')), ping, 1_000),
    ).rejects.toThrow('quebrou');
    await vi.advanceTimersByTimeAsync(3_000);

    expect(ping).not.toHaveBeenCalled();
  });
});
