import type { ReasoningBlock, ToolCall } from './ai.types';
import { readServerSentData } from './server-sent-data';

export interface AnthropicUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

export interface AnthropicStreamResult {
  text: string;
  usage: AnthropicUsage;
  reasoning?: ReasoningBlock[];
  toolCalls?: ToolCall[];
  truncated?: boolean;
}

export const MAX_TOKENS_STOP = 'max_tokens';

export interface AnthropicBlock {
  type?: string;
  text?: string;
  thinking?: string;
  signature?: string;
  data?: string;
  id?: string;
  name?: string;
  input?: unknown;
}

interface StreamEvent {
  type?: string;
  index?: number;
  message?: { usage?: AnthropicUsage };
  content_block?: AnthropicBlock;
  delta?: {
    type?: string;
    text?: string;
    thinking?: string;
    signature?: string;
    partial_json?: string;
    stop_reason?: string | null;
  };
  usage?: AnthropicUsage;
  error?: { type?: string; message?: string };
}

interface OpenBlock {
  block: AnthropicBlock;
  json: string;
}

function grow(open: OpenBlock, delta: NonNullable<StreamEvent['delta']>): void {
  const { block } = open;
  if (delta.type === 'text_delta') block.text = (block.text ?? '') + (delta.text ?? '');
  if (delta.type === 'thinking_delta') {
    block.thinking = (block.thinking ?? '') + (delta.thinking ?? '');
  }
  if (delta.type === 'signature_delta') {
    block.signature = (block.signature ?? '') + (delta.signature ?? '');
  }
  if (delta.type === 'input_json_delta') open.json += delta.partial_json ?? '';
}

function closed(open: OpenBlock): AnthropicBlock {
  return open.block.type === 'tool_use' && open.json
    ? { ...open.block, input: JSON.parse(open.json) }
    : open.block;
}

export function anthropicOutput(blocks: readonly AnthropicBlock[]): {
  text: string;
  reasoning?: ReasoningBlock[];
  toolCalls?: ToolCall[];
} {
  const reasoning: ReasoningBlock[] = blocks.flatMap((block): ReasoningBlock[] => {
    if (block.type === 'thinking') {
      return [
        {
          kind: 'text',
          text: block.thinking ?? '',
          ...(block.signature ? { signature: block.signature } : {}),
        },
      ];
    }
    return block.type === 'redacted_thinking' ? [{ kind: 'redacted', data: block.data ?? '' }] : [];
  });
  const toolCalls = blocks
    .filter((block) => block.type === 'tool_use')
    .map((block) => ({
      id: block.id ?? '',
      name: block.name ?? '',
      arguments: JSON.stringify(block.input ?? {}),
    }));
  return {
    text: blocks
      .filter((block) => block.type === 'text')
      .map((block) => block.text ?? '')
      .join(''),
    ...(reasoning.length > 0 ? { reasoning } : {}),
    ...(toolCalls.length > 0 ? { toolCalls } : {}),
  };
}

export async function readAnthropicStream(
  body: ReadableStream<Uint8Array>,
): Promise<AnthropicStreamResult> {
  const blocks = new Map<number, OpenBlock>();
  let usage: AnthropicUsage = {};
  let truncated = false;
  await readServerSentData(body, (payload) => {
    const event = JSON.parse(payload) as StreamEvent;
    if (event.type === 'error') {
      throw new Error(`${event.error?.type ?? 'error'}: ${event.error?.message ?? ''}`);
    }
    if (event.type === 'message_start') usage = { ...event.message?.usage };
    if (event.type === 'message_delta') {
      usage = { ...usage, ...event.usage };
      truncated = event.delta?.stop_reason === MAX_TOKENS_STOP;
    }
    const index = event.index ?? 0;
    if (event.type === 'content_block_start') {
      blocks.set(index, { block: { ...event.content_block }, json: '' });
    }
    if (event.type === 'content_block_delta' && event.delta) {
      const open = blocks.get(index) ?? { block: { type: 'text' }, json: '' };
      blocks.set(index, open);
      grow(open, event.delta);
    }
    return event.type === 'message_stop';
  });
  const ordered = [...blocks.entries()].sort(([a], [b]) => a - b).map(([, open]) => closed(open));
  return { ...anthropicOutput(ordered), ...(truncated ? { truncated } : {}), usage };
}
