import type { GatewayMessage, ReasoningBlock, ToolCall, VendorRequest } from './ai.types';

export interface ChatCompletionsToolCall {
  id?: string;
  function?: { name?: string; arguments?: string };
}

const TOOL_MARKUP =
  /<[\s/]*[|\uFF5C]|<\/?\s*(?:antml:)?(?:invoke|function_calls?|tool_calls?|parameter)\b/i;

export function hasToolMarkup(text: string): boolean {
  return TOOL_MARKUP.test(text);
}

export function reasoningText(blocks: readonly ReasoningBlock[] | undefined): string {
  return (blocks ?? []).map((block) => (block.kind === 'text' ? block.text : '')).join('');
}

export function reasoningFrom(text: string | null | undefined): ReasoningBlock[] | undefined {
  return text ? [{ kind: 'text', text }] : undefined;
}

export function chatCompletionsTools(request: VendorRequest): Record<string, unknown> {
  if (!request.tools?.length) return {};
  return {
    tools: request.tools.map((spec) => ({
      type: 'function',
      function: { name: spec.name, description: spec.description, parameters: spec.parameters },
    })),
    tool_choice: request.toolChoice ?? 'auto',
  };
}

export function chatCompletionsToolFields(
  message: GatewayMessage,
  withReasoning: boolean,
): Record<string, unknown> {
  if (message.role === 'tool') return { tool_call_id: message.toolCallId };
  const reasoning = reasoningText(message.reasoning);
  return {
    ...(message.toolCalls?.length
      ? {
          tool_calls: message.toolCalls.map((call) => ({
            id: call.id,
            type: 'function',
            function: { name: call.name, arguments: call.arguments },
          })),
        }
      : {}),
    ...(withReasoning && reasoning ? { reasoning_content: reasoning } : {}),
  };
}

export function toolCallsFrom(
  calls: readonly ChatCompletionsToolCall[] | undefined,
): ToolCall[] | undefined {
  if (!calls?.length) return undefined;
  return calls.map((call) => ({
    id: call.id ?? '',
    name: call.function?.name ?? '',
    arguments: call.function?.arguments ?? '',
  }));
}

export function anthropicTools(request: VendorRequest): Record<string, unknown> {
  if (!request.tools?.length) return {};
  return {
    tools: request.tools.map((spec) => ({
      name: spec.name,
      description: spec.description,
      input_schema: spec.parameters,
    })),
    tool_choice: { type: request.toolChoice ?? 'auto' },
  };
}

function anthropicReasoning(block: ReasoningBlock): Record<string, unknown> {
  return block.kind === 'text'
    ? {
        type: 'thinking',
        thinking: block.text,
        ...(block.signature ? { signature: block.signature } : {}),
      }
    : { type: 'redacted_thinking', data: block.data };
}

function parsedInput(argumentsText: string): unknown {
  try {
    return JSON.parse(argumentsText || '{}');
  } catch {
    return {};
  }
}

export function anthropicAssistantBlocks(
  message: GatewayMessage,
  text: readonly Record<string, unknown>[],
): Record<string, unknown>[] {
  return [
    ...(message.reasoning ?? []).map(anthropicReasoning),
    ...text,
    ...(message.toolCalls ?? []).map((call) => ({
      type: 'tool_use',
      id: call.id,
      name: call.name,
      input: parsedInput(call.arguments),
    })),
  ];
}

export function anthropicToolResult(message: GatewayMessage): Record<string, unknown> {
  return {
    type: 'tool_result',
    tool_use_id: message.toolCallId,
    content: typeof message.content === 'string' ? message.content : '',
  };
}
