import { z } from 'zod';

const recentTurnsSchema = z.object({
  turns: z.array(
    z.object({ from: z.enum(['student', 'coach']), text: z.string(), agoMinutes: z.number() }),
  ),
});

export function saidLately(
  state: Record<string, unknown>,
  from: 'student' | 'coach',
  withinMinutes: number,
): string[] {
  const read = recentTurnsSchema.safeParse(state.conversation);
  if (!read.success) return [];
  return read.data.turns
    .filter((turn) => turn.from === from && turn.agoMinutes <= withinMinutes)
    .map((turn) => turn.text);
}
