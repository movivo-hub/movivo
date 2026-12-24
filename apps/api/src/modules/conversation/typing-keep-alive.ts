export const TYPING_KEEP_ALIVE_MS = 10_000;

export async function whileTyping<T>(
  work: () => Promise<T>,
  ping: () => Promise<unknown>,
  everyMs: number = TYPING_KEEP_ALIVE_MS,
): Promise<T> {
  const timer = setInterval(() => {
    void ping().catch(() => undefined);
  }, everyMs);
  try {
    return await work();
  } finally {
    clearInterval(timer);
  }
}
