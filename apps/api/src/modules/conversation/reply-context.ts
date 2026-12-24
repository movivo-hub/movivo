import type { AgentContextSources, StateContext } from '../../core/agents/agent-context';

const CONVERSATION_SLICES = ['conversation', 'conversationWindow'] as const;

function withReplying(slices: StateContext['slices'], replyTo: string): StateContext['slices'] {
  const out = { ...slices };
  for (const key of CONVERSATION_SLICES) {
    const conversation = out[key];
    if (conversation && typeof conversation === 'object') {
      out[key] = { ...conversation, replyingTo: replyTo };
    }
  }
  return out;
}

export function withReplyTo(
  sources: AgentContextSources,
  replyTo: string | null | undefined,
): AgentContextSources {
  if (!replyTo) return sources;
  return {
    methodology: (...args) => sources.methodology(...args),
    state: async (slices) => {
      const context = await sources.state(slices);
      return { ...context, slices: withReplying(context.slices, replyTo) };
    },
  };
}
