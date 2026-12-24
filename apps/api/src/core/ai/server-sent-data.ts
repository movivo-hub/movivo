const DATA_PREFIX = 'data:';

export async function readServerSentData(
  body: ReadableStream<Uint8Array>,
  consume: (payload: string) => boolean,
): Promise<void> {
  const decoder = new TextDecoder();
  let pending = '';
  const consumeLine = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith(DATA_PREFIX)) return false;
    return consume(trimmed.slice(DATA_PREFIX.length).trim());
  };
  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    pending += decoder.decode(value, { stream: !done });
    const lines = pending.split('\n');
    pending = done ? '' : (lines.pop() ?? '');
    if (lines.some(consumeLine) || done) break;
  }
  await reader.cancel();
}
