export interface ChatCompletionUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

export interface ChatCompletionStreamResult {
  content: string;
  usage?: ChatCompletionUsage;
}

interface StreamChunk {
  choices?: { delta?: { content?: string | null } }[];
  usage?: ChatCompletionUsage | null;
}

const DATA_PREFIX = 'data:';
const DONE = '[DONE]';

export async function readChatCompletionStream(
  body: ReadableStream<Uint8Array>,
): Promise<ChatCompletionStreamResult> {
  const decoder = new TextDecoder();
  const parts: string[] = [];
  let usage: ChatCompletionUsage | undefined;
  let pending = '';

  const consume = (line: string): boolean => {
    const trimmed = line.trim();
    if (!trimmed.startsWith(DATA_PREFIX)) return false;
    const payload = trimmed.slice(DATA_PREFIX.length).trim();
    if (payload === DONE) return true;
    const chunk = JSON.parse(payload) as StreamChunk;
    const content = chunk.choices?.[0]?.delta?.content;
    if (content) parts.push(content);
    if (chunk.usage) usage = chunk.usage;
    return false;
  };

  const reader = body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    pending += decoder.decode(value, { stream: !done });
    const lines = pending.split('\n');
    pending = done ? '' : (lines.pop() ?? '');
    if (lines.some(consume) || done) break;
  }
  await reader.cancel();
  return { content: parts.join(''), ...(usage ? { usage } : {}) };
}
