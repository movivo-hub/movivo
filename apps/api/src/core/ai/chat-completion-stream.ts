import type { ToolCall } from './ai.types';
import { readServerSentData } from './server-sent-data';

export interface ChatCompletionUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  prompt_cache_hit_tokens?: number;
  prompt_cache_miss_tokens?: number;
}

export interface ChatCompletionStreamResult {
  content: string;
  usage?: ChatCompletionUsage;
  reasoning?: string;
  toolCalls?: ToolCall[];
  truncated?: boolean;
}

export const LENGTH_FINISH = 'length';

interface ToolCallDelta {
  index?: number;
  id?: string;
  function?: { name?: string; arguments?: string };
}

interface StreamChunk {
  choices?: {
    delta?: {
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: ToolCallDelta[];
    };
    finish_reason?: string | null;
  }[];
  usage?: ChatCompletionUsage | null;
}

const DONE = '[DONE]';

function gatherToolCall(calls: Map<number, ToolCall>, delta: ToolCallDelta): void {
  const index = delta.index ?? calls.size;
  const call = calls.get(index) ?? { id: '', name: '', arguments: '' };
  calls.set(index, {
    id: call.id || (delta.id ?? ''),
    name: call.name + (delta.function?.name ?? ''),
    arguments: call.arguments + (delta.function?.arguments ?? ''),
  });
}

export async function readChatCompletionStream(
  body: ReadableStream<Uint8Array>,
): Promise<ChatCompletionStreamResult> {
  const parts: string[] = [];
  const thoughts: string[] = [];
  const calls = new Map<number, ToolCall>();
  let usage: ChatCompletionUsage | undefined;
  let truncated = false;
  await readServerSentData(body, (payload) => {
    if (payload === DONE) return true;
    const chunk = JSON.parse(payload) as StreamChunk;
    const choice = chunk.choices?.[0];
    const delta = choice?.delta;
    if (choice?.finish_reason === LENGTH_FINISH) truncated = true;
    if (delta?.content) parts.push(delta.content);
    if (delta?.reasoning_content) thoughts.push(delta.reasoning_content);
    for (const call of delta?.tool_calls ?? []) gatherToolCall(calls, call);
    if (chunk.usage) usage = chunk.usage;
    return false;
  });
  return {
    content: parts.join(''),
    ...(truncated ? { truncated } : {}),
    ...(usage ? { usage } : {}),
    ...(thoughts.length > 0 ? { reasoning: thoughts.join('') } : {}),
    ...(calls.size > 0
      ? { toolCalls: [...calls.entries()].sort(([a], [b]) => a - b).map(([, call]) => call) }
      : {}),
  };
}
