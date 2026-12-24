import { WHATSAPP_BUBBLE_SEPARATOR } from '@movivo/shared';

import type { RouteItem } from './route-task';
import type { INTENTS } from './tasks';

type Intent = (typeof INTENTS)[number];
export type IntentClass = 'RECORD' | 'FLOW' | 'QUESTION' | 'CARE' | 'DISCARD';

export const INTENT_CLASS: Readonly<Record<Intent, IntentClass>> = {
  WATER_LOG: 'RECORD',
  FOOD_LOG: 'RECORD',
  FOOD_QUERY: 'RECORD',
  FOOD_CORRECTION: 'RECORD',
  LINK_REQUEST: 'RECORD',
  EXERCISE_SWAP: 'FLOW',
  SESSION_MOVE: 'FLOW',
  SESSION_ADD: 'FLOW',
  ROUTINE_CHANGE: 'FLOW',
  UNAVAILABILITY: 'FLOW',
  SHORT_ON_TIME: 'FLOW',
  START_DATE: 'FLOW',
  RECORD_UPDATE: 'FLOW',
  MEAL_SUGGESTION: 'FLOW',
  RECIPE_REQUEST: 'FLOW',
  RACE_PLANNING: 'FLOW',
  FUELING_FEEDBACK: 'FLOW',
  WORKOUT_REPORT: 'FLOW',
  HUMAN_REVIEW: 'FLOW',
  TRAINING_QUESTION: 'QUESTION',
  NUTRITION_QUESTION: 'QUESTION',
  HEALTH_QUESTION: 'QUESTION',
  FOOD_DIFFICULTY: 'QUESTION',
  MOTIVATION: 'QUESTION',
  PAIN_OR_SYMPTOM: 'CARE',
  LIFE_EVENT: 'CARE',
  GREETING: 'DISCARD',
  OUT_OF_SCOPE: 'DISCARD',
  WELLBEING_REPORT: 'DISCARD',
};

export interface RoutePlan {
  records: RouteItem[];
  link: boolean;
  flow: RouteItem | null;
  questions: RouteItem[];
  deferred: RouteItem[];
  dropped: Intent[];
}

export function substantiveItems(items: readonly RouteItem[]): RouteItem[] {
  return items.filter((item) => INTENT_CLASS[item.intent] !== 'DISCARD');
}

export function withAskingRecord(plan: RoutePlan, setAside: readonly RouteItem[]): RoutePlan {
  return {
    ...plan,
    flow: null,
    deferred: [...(plan.flow ? [plan.flow] : []), ...plan.deferred, ...setAside],
  };
}

export function planRoute(items: readonly RouteItem[]): RoutePlan {
  const plan: RoutePlan = {
    records: [],
    link: false,
    flow: null,
    questions: [],
    deferred: [],
    dropped: [],
  };
  for (const item of items) {
    const kind = INTENT_CLASS[item.intent];
    if (item.intent === 'LINK_REQUEST') plan.link = true;
    else if (kind === 'RECORD') plan.records.push(item);
    else if (kind === 'FLOW' && !plan.flow) plan.flow = item;
    else if (kind === 'FLOW') plan.deferred.push(item);
    else if (kind === 'QUESTION') plan.questions.push(item);
    else plan.dropped.push(item.intent);
  }
  return plan;
}

export const FAILED = 'FAILED';

const STATUS_ORDER = [
  'EMERGENCY',
  'ESCALATED',
  'ASKED',
  'EXECUTED',
  'INFORMED',
  'ANSWERED',
] as const;
export type ResultStatus = (typeof STATUS_ORDER)[number];

export function strongestStatus(statuses: readonly string[]): ResultStatus {
  return STATUS_ORDER.find((status) => statuses.includes(status)) ?? 'ANSWERED';
}

export interface ItemOutcome {
  item: RouteItem;
  reply: string | null;
  status: string;
}

export function needsVoice(plan: RoutePlan, records: readonly ItemOutcome[]): boolean {
  return (
    plan.questions.length > 0 ||
    plan.deferred.length > 0 ||
    plan.flow !== null ||
    records.some((outcome) => outcome.status === FAILED)
  );
}

type Facts = Record<string, string | boolean>;

export function multiTopicFacts(
  plan: RoutePlan,
  records: readonly ItemOutcome[],
  flow: ItemOutcome | null,
): Facts {
  const facts: Facts = {};
  const add = (prefix: string, values: readonly string[]) =>
    values.forEach((value, index) => (facts[`${prefix}${index + 1}`] = value));
  add(
    'action',
    records.flatMap((outcome) =>
      outcome.status !== FAILED && outcome.reply ? [outcome.reply] : [],
    ),
  );
  add(
    'failed',
    [...records, ...(flow ? [flow] : [])].flatMap((outcome) =>
      outcome.status === FAILED ? [outcome.item.text] : [],
    ),
  );
  add('sent', flow?.status !== FAILED && flow?.reply ? [flow.reply] : []);
  add(
    'question',
    plan.questions.map((item) => item.question ?? item.text),
  );
  add(
    'deferred',
    plan.deferred.map((item) => item.text),
  );
  if (plan.link) facts.link = true;
  return facts;
}

export function joinBubbles(parts: readonly (string | null | undefined)[]): string | null {
  const present = parts.filter((part): part is string => Boolean(part));
  return present.length > 0 ? present.join(WHATSAPP_BUBBLE_SEPARATOR) : null;
}
