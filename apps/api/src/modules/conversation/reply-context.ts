import type { AgentContextSources } from '../../core/agents/agent-context';

export function withReplyTo(
  sources: AgentContextSources,
  replyTo: string | null | undefined,
): AgentContextSources {
  if (!replyTo) return sources;
  return {
    methodology: (domains) => sources.methodology(domains),
    state: async (slices) => {
      const context = await sources.state(slices);
      const conversation = context.slices.conversation;
      if (!conversation || typeof conversation !== 'object') return context;
      return {
        ...context,
        slices: { ...context.slices, conversation: { ...conversation, replyingTo: replyTo } },
      };
    },
  };
}
