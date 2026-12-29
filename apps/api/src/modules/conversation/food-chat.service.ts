import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import {
  MEAL_SLOT_LABELS,
  personaOf,
  type FoodLogItem,
  type MealSlot,
  type NutritionPlanStructure,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { foodLogAckTask, type FoodLogAckInput } from '../nutrition/food-chat-tasks';
import {
  MERGED_MEAL_NOTE,
  alreadyLoggedMessage,
  assumedMealNote,
  foodLogMessage,
  foodLogRemovedMessage,
  foodQueryMessage,
  mealQuestionMessage,
  photoLooksImplausible,
  photoOfLoggedMealMessage,
  photoPortionCheckMessage,
  queuedMealQuestionMessage,
  unchangedMealMessage,
  waterMessage,
} from '../nutrition/food-chat';
import {
  FoodLogService,
  type ChatFoodDraft,
  type FoodReading,
  type PhotoInput,
} from '../nutrition/food-log.service';
import { mealChoices, targetKcal, trackedSlots } from '../nutrition/meal-routine';
import { extrasOf, namesFoodOf, sameReading } from '../nutrition/same-meal';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { addDays } from '../planning/calc/week-planner';
import { StudentStateReader } from '../student-state/student-state.reader';
import { addWaterToDay } from '../training/daily-check-in';
import * as msg from './messages';
import { MealQuestionStore } from './meal-question.store';
import { MealTrailStore } from './meal-trail.store';
import {
  RepeatedMealService,
  asLogItems,
  type LogSource,
  type StoredMeal,
} from './repeated-meal.service';
import {
  asksForMore,
  isBareConfirmation,
  mealChoiceFrom,
  mealSlotFromText,
  mealSlotsInText,
  mentionsYesterday,
} from './meal-words';
import { fold, healthRecords } from '../planning/tasks/common';

export const MEAL_ANSWER_TIMEOUT_MS = 2 * 3_600_000;
const SHORT_ANSWER_WORDS = 8;
const YES_TO_PHOTO =
  /^(?:(?:sim|s|isso|ta certo|esta certo|certo|exato|correto|claro|aham|uhum|inclui|pode (?:registrar|incluir))\b|comi(?: sim| tudo| junto| os dois| as duas)?[.!]*$|(?:tudo|todos|os dois|as duas)[.!]*$)/;
const YES_IN_PART = /\b(?:mas|so|menos|sem|nao|metade)\b/;
const NO_TO_PHOTO =
  /^(?:nao|n)[,.!]*(?: obrigad[oa]| precisa)?[.!]*$|\b(?:nao comi|comi nao|apaga|desconsidera|cancela|esquece|deixa de fora)\b/;

export interface FoodChatReply {
  status: 'LOGGED' | 'ASKED' | 'ANSWERED';
  messages: string[];
  alerts?: string[];
}

export interface FoodVoice {
  factsOnly?: boolean;
}

export interface CorrectionTarget {
  meal?: MealSlot | null;
  yesterday?: boolean;
}

const planForPrompt = (plan: NutritionPlanStructure | null) =>
  plan
    ? plan.meals
        .filter((meal) => (meal.options?.length ?? 0) > 0)
        .map((meal) => ({
          slot: meal.slot,
          options: (meal.options ?? []).map((option) => ({
            title: option.title,
            items: option.items.map((item) => ({ label: item.name, grams: item.grams })),
          })),
        }))
    : null;

const declaredPortions = (items: readonly FoodLogItem[]) =>
  items.filter(({ portionSource }) => portionSource === 'DECLARED').length;

const alreadyLogged = (meal: MealSlot): FoodChatReply => ({
  status: 'LOGGED',
  messages: [alreadyLoggedMessage(meal)],
});

export function unmatchedLabels(items: readonly FoodLogItem[]): string[] {
  return items
    .filter((item) => item.foodItemId === null && !item.estimatedPer100g)
    .map((item) => item.label);
}

@Injectable()
export class FoodChatService {
  constructor(
    private readonly foods: FoodLogService,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly db: TenantDatabase,
    private readonly trail: MealTrailStore,
    private readonly questions: MealQuestionStore,
    private readonly repeated: RepeatedMealService,
    private readonly queues: QueueManager,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FoodChatService.name);
  }

  async hasOpenQuestion(userId: string): Promise<boolean> {
    return (await this.questions.open(userId)).length > 0;
  }

  async logText(
    userId: string,
    text: string,
    now: Date = new Date(),
    { factsOnly = false }: FoodVoice = {},
  ): Promise<FoodChatReply> {
    const [plan, queried] = await Promise.all([
      this.foods.activePlan(userId),
      this.queried(userId),
    ]);
    if (!queried && isBareConfirmation(text)) {
      const confirmed = await this.confirmRecent(userId, now);
      if (confirmed) return confirmed;
    }
    const mentioned = mealSlotsInText(text);
    const stated = mentioned.length === 1 ? mentioned[0] : undefined;
    const { today } = await this.foods.day(userId, undefined, now);
    const yesterday = mentionsYesterday(text, today);
    const { drafts, needsClarification } = await this.foods.draftsFromText(userId, { text }, now, {
      ...(stated ? { fallbackMeal: stated } : {}),
      ...(queried ? { queried } : {}),
      ...(yesterday ? { yesterday: true } : {}),
      plan: planForPrompt(plan),
    });
    const [only, ...others] = drafts;
    if (!only) {
      return { status: 'ASKED', messages: [needsClarification ?? msg.FOOD_CLARIFICATION_FALLBACK] };
    }
    const date = yesterday ? addDays(today, -1) : today;
    const isMore = asksForMore(text);
    const told =
      others.length === 0 && !isMore
        ? await this.repeated.toldBefore(userId, only, date, now)
        : null;
    if (told) {
      await this.foods.remove(userId, only.logId);
      const updated = await this.applyCorrection(userId, told, text, now, { factsOnly });
      return updated ?? alreadyLogged(told.meal);
    }
    const named = drafts.filter((draft) => draft.mealStated);
    const logged =
      named.length > 0
        ? await this.finishAll(
            userId,
            named.map((draft) => ({
              logId: draft.logId,
              meal: draft.meal,
              items: asLogItems(draft.items),
            })),
            'TEXT',
            now,
            { factsOnly, ...(yesterday ? { date } : {}) },
          )
        : { status: 'LOGGED' as const, messages: [] };
    const questions = yesterday ? [] : await this.settlePhotos(userId, named, now);
    for (const draft of drafts.filter((d) => !d.mealStated)) {
      questions.push(...(await this.askMeal(userId, draft, 'TEXT', now, !isMore)).messages);
    }
    return questions.length > 0
      ? { status: 'ASKED', messages: [...logged.messages, ...questions] }
      : logged;
  }

  async logPhoto(
    userId: string,
    photo: PhotoInput,
    caption: string | null,
    now: Date = new Date(),
  ): Promise<FoodChatReply> {
    const meal = mealSlotFromText(caption);
    const draft = await this.foods.draftFromPhoto(
      userId,
      photo,
      { ...(meal ? { meal } : {}), ...(caption ? { caption } : {}) },
      now,
    );
    if (draft.items.length === 0) {
      await this.foods.remove(userId, draft.logId);
      return { status: 'ASKED', messages: [msg.FOOD_CLARIFICATION_FALLBACK] };
    }
    const isMore = asksForMore(caption ?? '');
    const { today } = await this.foods.day(userId, undefined, now);
    const told = isMore ? null : await this.repeated.justLogged(userId, draft, today);
    if (told) return this.photoOfTold(userId, told, draft.logId, asLogItems(draft.items));
    if (!draft.mealStated) return this.askMeal(userId, draft, 'PHOTO', now, !isMore);
    return this.completePhoto(
      userId,
      draft.logId,
      draft.meal,
      asLogItems(draft.items),
      draft.totals.energyKcal,
      now,
    );
  }

  async describePhoto(
    userId: string,
    photo: PhotoInput,
    caption: string | null,
    now: Date = new Date(),
  ): Promise<string[]> {
    const reading = await this.foods.readPhoto(userId, photo, caption ? { caption } : {}, now);
    return (reading?.items ?? []).map((item) => `${item.label} (cerca de ${item.grams} g)`);
  }

  async answerMealQuestion(
    userId: string,
    text: string,
    now: Date = new Date(),
  ): Promise<FoodChatReply | null> {
    const [head] = await this.questions.open(userId);
    if (!head) return null;
    const meal = mealChoiceFrom(text, head.choices);
    if (!meal || !(await this.questions.take(userId, head.logId))) return null;
    const draft = await this.foods.find(userId, head.logId);
    const reply =
      draft && !draft.confirmed
        ? draft.source === 'PHOTO'
          ? await this.photoAnswered(userId, draft, meal, now)
          : await this.finish(userId, draft.id, meal, draft.items, 'TEXT', now)
        : null;
    const next = await this.nextQuestion(userId, now);
    if (!reply) return next ? { status: 'ASKED', messages: [next] } : null;
    return next ? { status: 'ASKED', messages: [...reply.messages, next] } : reply;
  }

  async resolveUnanswered(
    userId: string,
    logId: string,
    now: Date = new Date(),
  ): Promise<string[]> {
    const [head] = await this.questions.open(userId);
    if (!(await this.questions.take(userId, logId))) return [];
    const draft = await this.foods.find(userId, logId);
    if (!draft || draft.confirmed) return [];
    const told =
      draft.source === 'PHOTO'
        ? await this.repeated.photoLoggedIn(userId, draft.meal, draft, now)
        : null;
    if (told) await this.foods.remove(userId, draft.id);
    const assumed = told
      ? []
      : [
          assumedMealNote(draft.meal),
          ...(await this.finish(userId, draft.id, draft.meal, draft.items, draft.source, now))
            .messages,
        ];
    const next = head?.logId === logId ? await this.nextQuestion(userId, now) : null;
    return next ? [...assumed, next] : assumed;
  }

  async answerPhotoCheck(
    userId: string,
    text: string,
    now: Date = new Date(),
  ): Promise<FoodChatReply | null> {
    const logId = await this.trail.read(userId, 'photo-check');
    if (!logId) return null;
    const draft = await this.foods.find(userId, logId);
    if (!draft) {
      await this.trail.clear(userId, 'photo-check');
      return null;
    }
    const t = fold(text).trim();
    if (YES_TO_PHOTO.test(t) && !YES_IN_PART.test(t)) {
      await this.trail.clear(userId, 'photo-check');
      return this.finish(userId, draft.id, draft.meal, draft.items, 'PHOTO', now);
    }
    if (NO_TO_PHOTO.test(t)) {
      await this.trail.clear(userId, 'photo-check');
      await this.foods.remove(userId, draft.id);
      return { status: 'LOGGED', messages: [msg.PHOTO_CHECK_DISCARDED_MESSAGE] };
    }
    const isShortAmount = /\d/.test(t) && t.split(/\s+/).length <= SHORT_ANSWER_WORDS;
    if (!isShortAmount && !namesFoodOf(text, draft.items)) return null;
    const reading = await this.foods.readText(userId, { text }, now, {
      previous: {
        meal: draft.meal,
        items: draft.items.map((i) => ({ label: i.label, grams: i.grams })),
      },
    });
    if (reading.items.length === 0) return null;
    await this.trail.clear(userId, 'photo-check');
    const items = asLogItems(reading.items);
    return this.finish(userId, draft.id, draft.meal, items, 'TEXT', now);
  }

  async queryText(userId: string, text: string, now: Date = new Date()): Promise<FoodChatReply> {
    const plan = await this.foods.activePlan(userId);
    const reading = await this.foods.readText(userId, { text }, now, { plan: planForPrompt(plan) });
    if (reading.items.length === 0) {
      return {
        status: 'ASKED',
        messages: [reading.needsClarification ?? msg.FOOD_QUERY_CLARIFICATION],
      };
    }
    return this.answerQuery(userId, reading, false);
  }

  async queryPhoto(
    userId: string,
    photo: PhotoInput,
    caption: string | null,
    now: Date = new Date(),
  ): Promise<FoodChatReply> {
    const reading = await this.foods.readPhoto(userId, photo, caption ? { caption } : {}, now);
    if (!reading || reading.items.length === 0) {
      return { status: 'ASKED', messages: [msg.FOOD_QUERY_CLARIFICATION] };
    }
    return this.answerQuery(userId, reading, true);
  }

  async correct(
    userId: string,
    text: string,
    target: CorrectionTarget = {},
    now: Date = new Date(),
    voice: FoodVoice = {},
  ): Promise<FoodChatReply | null> {
    const previous = await this.correctionTarget(userId, target, now);
    if (previous && isBareConfirmation(text)) return alreadyLogged(previous.meal);
    if (!target.meal && !target.yesterday && (await this.isAboutQuestion(userId, text, previous))) {
      return this.logText(userId, text, now, voice);
    }
    if (!previous) return null;
    return (
      (await this.applyCorrection(userId, previous, text, now, voice)) ?? {
        status: 'ASKED',
        messages: [unchangedMealMessage(previous.meal, previous.items)],
      }
    );
  }

  async addWater(userId: string, ml: number, now: Date = new Date()): Promise<FoodChatReply> {
    const day = await this.foods.day(userId, undefined, now);
    const total = await this.db.runAsUser(userId, 'USER', (tx) =>
      addWaterToDay(tx, userId, day.today, ml),
    );
    return { status: 'LOGGED', messages: [waterMessage(ml, total, day.targets?.waterMl ?? null)] };
  }

  private async answerQuery(
    userId: string,
    reading: FoodReading,
    fromPhoto: boolean,
  ): Promise<FoodChatReply> {
    const items = asLogItems(reading.items);
    await this.trail.mark(
      userId,
      'query',
      JSON.stringify(items.map((item) => ({ label: item.label, grams: item.grams }))),
    );
    return {
      status: 'ANSWERED',
      messages: [
        foodQueryMessage({
          items,
          totals: reading.totals,
          portionsEstimated: fromPhoto,
          unmatchedLabels: unmatchedLabels(items),
        }),
      ],
    };
  }

  private async correctionTarget(
    userId: string,
    target: CorrectionTarget,
    now: Date,
  ): Promise<StoredMeal | null> {
    const { today } = await this.foods.day(userId, undefined, now);
    const lastId = await this.trail.read(userId, 'last');
    const lastTold = async () =>
      (lastId ? await this.foods.find(userId, lastId) : null) ??
      (await this.foods.latestLog(userId, today));
    if (!target.meal && !target.yesterday) return lastTold();
    const date = target.yesterday ? addDays(today, -1) : today;
    const asked = await this.foods.latestLog(userId, date, target.meal ?? undefined);
    return asked ?? (target.yesterday ? null : lastTold());
  }

  private async isAboutQuestion(
    userId: string,
    text: string,
    previous: StoredMeal | null,
  ): Promise<boolean> {
    const [head] = await this.questions.open(userId);
    const asked = head ? await this.foods.find(userId, head.logId) : null;
    return (
      asked !== null &&
      !asked.confirmed &&
      namesFoodOf(text, asked.items) &&
      !namesFoodOf(text, previous?.items ?? [])
    );
  }

  private async applyCorrection(
    userId: string,
    previous: StoredMeal,
    text: string,
    now: Date,
    { factsOnly = false }: FoodVoice,
  ): Promise<FoodChatReply | null> {
    const reading = await this.foods.readText(userId, { text }, now, {
      previous: {
        meal: previous.meal,
        items: previous.items.map((i) => ({ label: i.label, grams: i.grams })),
      },
    });
    if (reading.discard) return this.removeMeal(userId, previous, now);
    if (reading.items.length === 0) {
      return {
        status: 'ASKED',
        messages: [reading.needsClarification ?? msg.FOOD_CLARIFICATION_FALLBACK],
      };
    }
    const read = asLogItems(reading.items);
    const meal = reading.meal ?? previous.meal;
    const hasNewItems = !sameReading(read, previous.items);
    const mayBeTwice = reading.repeated || meal !== previous.meal || !hasNewItems;
    const twin = mayBeTwice
      ? await this.repeated.twinOf(
          userId,
          previous,
          { meal, items: read, toldAsRepeated: reading.repeated },
          now,
        )
      : null;
    if (!hasNewItems && meal === previous.meal && !twin) return null;
    if (twin) await this.foods.remove(userId, twin.id);
    const items =
      twin && !hasNewItems && declaredPortions(twin.items) > declaredPortions(previous.items)
        ? twin.items
        : read;
    await this.foods.replaceItems(userId, previous.id, meal, items);
    await this.trail.mark(userId, 'last', previous.id);
    const reply = await this.reply(userId, previous.id, meal, items, 'TEXT', now, {
      corrected: true,
      date: previous.loggedOn,
      factsOnly,
    });
    return twin ? { ...reply, messages: [MERGED_MEAL_NOTE, ...reply.messages] } : reply;
  }

  private async removeMeal(
    userId: string,
    { id, meal, loggedOn }: StoredMeal,
    now: Date,
  ): Promise<FoodChatReply> {
    await this.foods.remove(userId, id);
    if ((await this.trail.read(userId, 'last')) === id) await this.trail.clear(userId, 'last');
    const day = await this.foods.day(userId, undefined, now);
    return {
      status: 'LOGGED',
      messages: [
        foodLogRemovedMessage({
          meal,
          day: {
            totals: day.totals,
            targetKcal: day.targets ? targetKcal(day.targets) : null,
            targetProteinG: day.targets?.proteinG ?? null,
          },
          otherDay: loggedOn !== day.today,
        }),
      ],
    };
  }

  private async askMeal(
    userId: string,
    draft: ChatFoodDraft,
    source: LogSource,
    now: Date,
    maybeSameMeal: boolean,
  ): Promise<FoodChatReply> {
    if (maybeSameMeal && (await this.repeated.joinOpenQuestion(userId, draft, source))) {
      const question = await this.nextQuestion(userId, now);
      return { status: 'ASKED', messages: question ? [question] : [] };
    }
    const [logged, plan] = await Promise.all([
      this.loggedMeals(userId, now),
      this.foods.activePlan(userId),
    ]);
    const choices = mealChoices(plan?.meals.map((meal) => meal.slot) ?? [], logged);
    const position = await this.questions.push(userId, { logId: draft.logId, choices });
    const job: FollowUpJob = { kind: 'MEAL_ANSWER_TIMEOUT', userId, logId: draft.logId };
    await this.queues.enqueue(QUEUE.studentFollowUp, 'meal-answer-timeout', job, {
      jobId: `meal-answer-timeout_${draft.logId}`,
      delay: MEAL_ANSWER_TIMEOUT_MS,
    });
    await this.trail.clear(userId, 'query');
    const labels = draft.items.map((item) => item.label);
    return {
      status: 'ASKED',
      messages: [
        position === 1
          ? mealQuestionMessage(labels, choices, logged)
          : queuedMealQuestionMessage(labels),
      ],
    };
  }

  private async loggedMeals(userId: string, now: Date): Promise<MealSlot[]> {
    const { logs } = await this.foods.day(userId, undefined, now);
    return logs.filter((log) => log.confirmed).map((log) => log.meal);
  }

  private async nextQuestion(userId: string, now: Date): Promise<string | null> {
    const [head] = await this.questions.open(userId);
    const draft = head ? await this.foods.find(userId, head.logId) : null;
    return head && draft
      ? mealQuestionMessage(
          draft.items.map((item) => item.label),
          head.choices,
          await this.loggedMeals(userId, now),
        )
      : null;
  }

  private async confirmRecent(userId: string, now: Date): Promise<FoodChatReply | null> {
    const question = await this.nextQuestion(userId, now);
    if (question) return { status: 'ASKED', messages: [question] };
    const logId = await this.trail.read(userId, 'just-logged');
    const log = logId ? await this.foods.find(userId, logId) : null;
    return log ? alreadyLogged(log.meal) : null;
  }

  private async settlePhotos(
    userId: string,
    told: readonly ChatFoodDraft[],
    now: Date,
  ): Promise<string[]> {
    const [before] = told.length > 0 ? await this.questions.open(userId) : [];
    if (!before) return [];
    const extras = await this.repeated.settleOpenPhotos(userId, told);
    const [head] = await this.questions.open(userId);
    const next = head && head.logId !== before.logId ? await this.nextQuestion(userId, now) : null;
    return next ? [...extras, next] : extras;
  }

  private async photoOfTold(
    userId: string,
    told: StoredMeal,
    draftId: string,
    items: FoodLogItem[],
  ): Promise<FoodChatReply> {
    const question = await this.repeated.askAboutExtras(
      userId,
      draftId,
      told.meal,
      extrasOf(items, told.items),
    );
    return question
      ? { status: 'ASKED', messages: [question] }
      : { status: 'LOGGED', messages: [photoOfLoggedMealMessage(told.meal)] };
  }

  private async photoAnswered(
    userId: string,
    photo: StoredMeal & { energyKcal: number },
    meal: MealSlot,
    now: Date,
  ): Promise<FoodChatReply> {
    const told = await this.repeated.photoLoggedIn(userId, meal, photo, now);
    return told
      ? this.photoOfTold(userId, told, photo.id, photo.items)
      : this.completePhoto(userId, photo.id, meal, photo.items, photo.energyKcal, now);
  }

  private async completePhoto(
    userId: string,
    logId: string,
    meal: MealSlot,
    items: FoodLogItem[],
    energyKcal: number,
    now: Date,
  ): Promise<FoodChatReply> {
    if (
      photoLooksImplausible({
        meal,
        energyKcal,
        plannedKcal: await this.plannedKcal(userId, meal, now),
      })
    ) {
      await this.foods.replaceItems(userId, logId, meal, items);
      await this.trail.mark(userId, 'photo-check', logId);
      return {
        status: 'ASKED',
        messages: [photoPortionCheckMessage({ meal, items, energyKcal })],
      };
    }
    return this.finish(userId, logId, meal, items, 'PHOTO', now);
  }

  private async finish(
    userId: string,
    logId: string,
    meal: MealSlot,
    items: FoodLogItem[],
    source: LogSource,
    now: Date,
    options: { date?: string } = {},
  ): Promise<FoodChatReply> {
    return this.finishAll(userId, [{ logId, meal, items }], source, now, options);
  }

  private async finishAll(
    userId: string,
    logs: ReadonlyArray<{ logId: string; meal: MealSlot; items: FoodLogItem[] }>,
    source: LogSource,
    now: Date,
    options: { date?: string } & FoodVoice = {},
  ): Promise<FoodChatReply> {
    for (const log of logs) {
      await this.foods.confirm(userId, log.logId, { meal: log.meal, items: log.items });
    }
    const lastId = logs[logs.length - 1]?.logId;
    if (lastId) {
      await this.trail.mark(userId, 'last', lastId);
      await this.trail.mark(userId, 'just-logged', lastId);
    }
    await this.trail.clear(userId, 'query');
    const messages: string[] = [];
    const alerts: string[] = [];
    for (const [index, log] of logs.entries()) {
      const reply = await this.reply(userId, log.logId, log.meal, log.items, source, now, {
        corrected: false,
        brief: index < logs.length - 1,
        ...options,
      });
      messages.push(...reply.messages);
      alerts.push(...(reply.alerts ?? []));
    }
    return { status: 'LOGGED', messages, ...(alerts.length > 0 ? { alerts } : {}) };
  }

  private async reply(
    userId: string,
    logId: string,
    meal: MealSlot,
    items: FoodLogItem[],
    source: LogSource,
    now: Date,
    options: { corrected: boolean; brief?: boolean; date?: string } & FoodVoice,
  ): Promise<FoodChatReply> {
    const [day, plan] = await Promise.all([
      this.foods.day(userId, options.date, now),
      this.foods.activePlan(userId),
    ]);
    const otherDay = day.date !== day.today;
    const confirmed = day.logs.filter((log) => log.confirmed);
    const own = confirmed.find((log) => log.id === logId);
    const mealTotals = own?.totals ?? { energyKcal: 0, proteinG: 0, carbsG: 0, fatG: 0 };
    const mid = day.targets ? targetKcal(day.targets) : null;
    const plannedMeal = plan?.meals.find((m) => m.slot === meal);
    const loggedSlots = new Set(confirmed.map((log) => log.meal));
    const remaining =
      plan && !otherDay ? trackedSlots(plan).filter((slot) => !loggedSlots.has(slot)) : [];
    const unmatched = unmatchedLabels(items);
    const allergenHit = await this.allergenIn(userId, items, now);

    const comment =
      options.brief || options.factsOnly
        ? null
        : await this.comment(userId, now, {
            firstName: day.firstName,
            mealLabel: MEAL_SLOT_LABELS[meal],
            items: items.map((i) => ({ label: i.label, grams: i.grams })),
            meal: {
              energyKcal: Math.round(mealTotals.energyKcal),
              proteinG: Math.round(mealTotals.proteinG),
              carbsG: Math.round(mealTotals.carbsG),
              fatG: Math.round(mealTotals.fatG),
            },
            planned:
              plannedMeal && mid
                ? {
                    energyKcal: Math.round(plannedMeal.energyShare * mid),
                    proteinG: plannedMeal.proteinG,
                  }
                : null,
            dayTotals: day.totals,
            dayTargets: day.targets
              ? {
                  energyMinKcal: day.targets.energyKcal.min,
                  energyMaxKcal: day.targets.energyKcal.max,
                  proteinG: day.targets.proteinG,
                  fiberG: day.targets.fiberG,
                }
              : null,
            remainingMeals: remaining.map((slot) => MEAL_SLOT_LABELS[slot]),
            unmatchedItems: unmatched.length,
            source,
          });
    const text = foodLogMessage({
      meal,
      items,
      mealTotals: {
        energyKcal: mealTotals.energyKcal,
        proteinG: mealTotals.proteinG,
        carbsG: mealTotals.carbsG,
        fatG: mealTotals.fatG,
      },
      day: {
        totals: day.totals,
        targetKcal: mid,
        targetProteinG: day.targets?.proteinG ?? null,
      },
      comment,
      portionsEstimated: source === 'PHOTO',
      unmatchedLabels: unmatched,
      otherDay,
      withDay: options.brief !== true,
    });
    const logged = options.corrected ? `Corrigido! ${text}` : text;
    const alerts = allergenHit ? [msg.allergenLoggedMessage(allergenHit)] : [];
    return {
      status: 'LOGGED',
      messages: [...alerts, logged],
      ...(alerts.length > 0 ? { alerts } : {}),
    };
  }

  private async comment(userId: string, now: Date, input: FoodLogAckInput): Promise<string | null> {
    try {
      const run = await this.runner.run(foodLogAckTask, input, {
        userId,
        sources: this.sources(userId, now),
        persona: await this.personaFor(userId, now),
      });
      return run.output.comment;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn(
        { userId, taskId: error.taskId },
        'registro sem comentário do nutricionista',
      );
      return null;
    }
  }

  private async allergenIn(
    userId: string,
    items: readonly FoodLogItem[],
    now: Date,
  ): Promise<string | null> {
    const read = await this.state.read(userId, ['safety'], now);
    const allergens = healthRecords(read.slices as Record<string, unknown>)
      .filter((record) => record.kind === 'FOOD_ALLERGY')
      .map((record) => record.summary.replace(/\s*\(.*\)\s*$/, '').trim())
      .filter((name) => name.length >= 3);
    const labels = items.map((item) => fold(item.label));
    return (
      allergens.find((allergen) => labels.some((label) => label.includes(fold(allergen)))) ?? null
    );
  }

  private async personaFor(userId: string, now: Date) {
    const read = await this.state.read(userId, ['identity'], now);
    const sex = (read.slices.identity as { biologicalSex?: string | null } | undefined)
      ?.biologicalSex;
    return personaOf(sex);
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }

  private async queried(userId: string): Promise<{ label: string; grams: number }[] | null> {
    const raw = await this.trail.read(userId, 'query');
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { label: string; grams: number }[];
      return Array.isArray(parsed) && parsed.length > 0 ? parsed.slice(0, 20) : null;
    } catch {
      return null;
    }
  }

  private async plannedKcal(userId: string, meal: MealSlot, now: Date): Promise<number | null> {
    const [day, plan] = await Promise.all([
      this.foods.day(userId, undefined, now),
      this.foods.activePlan(userId),
    ]);
    const share = plan?.meals.find((m) => m.slot === meal)?.energyShare;
    return share && day.targets ? Math.round(share * targetKcal(day.targets)) : null;
  }
}
