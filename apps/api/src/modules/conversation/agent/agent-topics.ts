import { INTENT_CLASS } from '../inbound-route';
import { questionTopicOf, type QuestionTopic } from '../question-domains';
import type { RouteItem } from '../route-task';

const FLOW_TOPICS: Partial<Record<RouteItem['intent'], QuestionTopic>> = {
  EXERCISE_SWAP: 'TRAINING',
  SESSION_MOVE: 'TRAINING',
  SESSION_ADD: 'TRAINING',
  ROUTINE_CHANGE: 'TRAINING',
  UNAVAILABILITY: 'TRAINING',
  SHORT_ON_TIME: 'TRAINING',
  WORKOUT_REPORT: 'TRAINING',
  RACE_PLANNING: 'TRAINING',
  FUELING_FEEDBACK: 'TRAINING',
  MEAL_SUGGESTION: 'NUTRITION',
  RECIPE_REQUEST: 'NUTRITION',
};

const ACTION_INTENTS: ReadonlySet<RouteItem['intent']> = new Set([
  'WATER_LOG',
  'FOOD_LOG',
  'FOOD_CORRECTION',
  'RECORD_UPDATE',
  'WORKOUT_REPORT',
  'EXERCISE_SWAP',
  'SESSION_MOVE',
  'SESSION_ADD',
  'ROUTINE_CHANGE',
  'UNAVAILABILITY',
  'SHORT_ON_TIME',
  'START_DATE',
]);

export function asksForAction(items: readonly RouteItem[]): boolean {
  return items.some((item) => ACTION_INTENTS.has(item.intent));
}

export interface AgentTopics {
  topic: QuestionTopic;
  alsoTopic?: QuestionTopic;
}

export function agentTopicsOf(items: readonly RouteItem[]): AgentTopics {
  const questions = items
    .filter((item) => INTENT_CLASS[item.intent] === 'QUESTION')
    .map((item) => questionTopicOf(item.intent));
  const flows = items.flatMap((item) => FLOW_TOPICS[item.intent] ?? []);
  const [topic = 'GENERAL', alsoTopic] = [...new Set([...questions, ...flows])];
  return { topic, ...(alsoTopic ? { alsoTopic } : {}) };
}

export function questionsOf(items: readonly RouteItem[]): string[] {
  return items.flatMap((item) => (item.question ? [item.question] : []));
}
