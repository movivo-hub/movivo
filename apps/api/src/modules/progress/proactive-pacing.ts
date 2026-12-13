export const PROACTIVE_FLOWS: ReadonlySet<string> = new Set([
  'missed',
  'training',
  'nutrition',
  'meal-reminder',
  'day-summary',
  'logging-gap',
  'silence',
  'nudge',
]);
export const PROACTIVE_LIMIT = 3;
export const PROACTIVE_WINDOW_MS = 3 * 3_600_000;
export const OPEN_QUESTION_WINDOW_MS = 6 * 3_600_000;
const DEFER_MARGIN_MS = 60_000;

export interface ConversationTurn {
  direction: 'INBOUND' | 'OUTBOUND';
  text: string;
  at: Date;
}

export interface PacingFacts {
  recentSends: readonly number[];
  openQuestion: boolean;
}

export type PacingDecision =
  | { verdict: 'SEND'; messages: string[] }
  | { verdict: 'DEFER'; delayMs: number }
  | { verdict: 'DROP' };

export function isProactive(dedupeId: string): boolean {
  return PROACTIVE_FLOWS.has(dedupeId.split('_')[0] ?? '');
}

export function hasOpenQuestion(turns: readonly ConversationTurn[], now: Date): boolean {
  const since = now.getTime() - OPEN_QUESTION_WINDOW_MS;
  const recent = turns
    .filter((turn) => turn.at.getTime() >= since)
    .sort((a, b) => a.at.getTime() - b.at.getTime());
  const lastAnswer = recent.findLastIndex((turn) => turn.direction === 'INBOUND');
  return recent.slice(lastAnswer + 1).some((turn) => turn.text.includes('?'));
}

function withoutQuestionSentences(line: string): string {
  return line
    .split(/(?<=[.!?])\s+/)
    .filter((sentence) => !sentence.trim().endsWith('?'))
    .join(' ')
    .trim();
}

export function withoutQuestions(messages: readonly string[]): string[] {
  return messages.flatMap((message) => {
    const text = message
      .split('\n')
      .map((line) => (line.trim() ? withoutQuestionSentences(line) : line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text ? [text] : [];
  });
}

export function pace(messages: readonly string[], facts: PacingFacts, now: Date): PacingDecision {
  const inWindow = facts.recentSends.filter((at) => now.getTime() - at < PROACTIVE_WINDOW_MS);
  if (inWindow.length >= PROACTIVE_LIMIT) {
    return {
      verdict: 'DEFER',
      delayMs: Math.min(...inWindow) + PROACTIVE_WINDOW_MS - now.getTime() + DEFER_MARGIN_MS,
    };
  }
  const kept = facts.openQuestion ? withoutQuestions(messages) : [...messages];
  return kept.length === 0 ? { verdict: 'DROP' } : { verdict: 'SEND', messages: kept };
}
