import { fold } from '../planning/tasks/common';

export const PROACTIVE_FLOWS: ReadonlySet<string> = new Set([
  'training',
  'nutrition',
  'day-summary',
  'silence',
]);
export const PROACTIVE_LIMIT = 3;
export const PROACTIVE_WINDOW_MS = 3 * 3_600_000;
export const OPEN_QUESTION_WINDOW_MS = 6 * 3_600_000;
const DEFER_MARGIN_MS = 60_000;
const REPEAT_MIN_WORDS = 6;
const REPEAT_OVERLAP = 0.8;

export interface ConversationTurn {
  direction: 'INBOUND' | 'OUTBOUND';
  text: string;
  at: Date;
}

export interface PacingFacts {
  recentSends: readonly number[];
  openQuestion: boolean;
  alreadySaid: readonly string[];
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

type SentenceTest = (sentence: string) => boolean;

const sentencesOf = (line: string): string[] => line.split(/(?<=[.!?])\s+/);

function keepSentences(messages: readonly string[], keep: SentenceTest): string[] {
  return messages.flatMap((message) => {
    const text = message
      .split('\n')
      .map((line) => (line.trim() ? sentencesOf(line).filter(keep).join(' ').trim() : line))
      .join('\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return text ? [text] : [];
  });
}

export function withoutQuestions(messages: readonly string[]): string[] {
  return keepSentences(messages, (sentence) => !sentence.trim().endsWith('?'));
}

const ABOUT_FOOD =
  /\b(aliment|comida|comeu|comer|comendo|refeic|dieta|cardapio|almoc|jant|lanch|cafe da manha)/;

export function withoutFoodQuestions(messages: readonly string[]): string[] {
  return keepSentences(
    messages,
    (sentence) => !(sentence.trim().endsWith('?') && ABOUT_FOOD.test(fold(sentence))),
  );
}

const wordsOf = (sentence: string): Set<string> =>
  new Set(fold(sentence).match(/[\p{L}\d]+/gu) ?? []);

const numbersOf = (words: ReadonlySet<string>): string =>
  [...words]
    .filter((word) => /^\d+$/.test(word))
    .sort()
    .join(' ');

function sameSentence(a: ReadonlySet<string>, b: ReadonlySet<string>): boolean {
  if (a.size < REPEAT_MIN_WORDS || numbersOf(a) !== numbersOf(b)) return false;
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / Math.max(a.size, b.size) >= REPEAT_OVERLAP;
}

export function withoutRepeats(messages: readonly string[], said: readonly string[]): string[] {
  const before = said.flatMap((text) => text.split('\n').flatMap(sentencesOf)).map(wordsOf);
  return keepSentences(messages, (sentence) => {
    const words = wordsOf(sentence);
    return !before.some((other) => sameSentence(words, other));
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
  const fresh = withoutRepeats(messages, facts.alreadySaid);
  const kept = facts.openQuestion ? withoutQuestions(fresh) : fresh;
  return kept.length === 0 ? { verdict: 'DROP' } : { verdict: 'SEND', messages: kept };
}
