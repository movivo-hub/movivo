import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  MEAL_SLOT_LABELS,
  personaOf,
  type FoodDraftItem,
  type FoodLogItem,
  type MealSlot,
  type NutritionPlanStructure,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { foodLogAckTask, type FoodLogAckInput } from '../nutrition/food-chat-tasks';
import {
  alreadyLoggedMessage,
  assumedMealNote,
  foodLogMessage,
  foodLogRemovedMessage,
  foodQueryMessage,
  mealQuestionMessage,
  photoLooksImplausible,
  photoPortionCheckMessage,
  queuedMealQuestionMessage,
  waterMessage,
} from '../nutrition/food-chat';
import {
  FoodLogService,
  type ChatFoodDraft,
  type FoodReading,
  type PhotoInput,
} from '../nutrition/food-log.service';
import { mealChoices, targetKcal, trackedSlots } from '../nutrition/meal-routine';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { addDays } from '../planning/calc/week-planner';
import { StudentStateReader } from '../student-state/student-state.reader';
import { addWaterToDay } from '../training/daily-check-in';
import * as msg from './messages';
import { MealQuestionStore } from './meal-question.store';
import {
  isBareConfirmation,
  mealChoiceFrom,
  mealSlotFromText,
  mealSlotsInText,
  mentionsYesterday,
} from './meal-words';
import { fold, healthRecords } from '../planning/tasks/common';

export const EXPECTING_LOG_TTL_SECONDS = 3 * 3_600;
export const MEAL_ANSWER_TIMEOUT_MS = 2 * 3_600_000;
const LAST_LOG_TTL_SECONDS = 2 * 3_600;
const JUST_LOGGED_TTL_SECONDS = 45 * 60;
const PHOTO_CHECK_TTL_SECONDS = 6 * 3_600;
const QUERY_TTL_SECONDS = 30 * 60;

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

const asLogItems = (items: readonly FoodDraftItem[]): FoodLogItem[] =>
  items.map(({ matchedName: _matched, ...rest }) => rest);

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
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly questions: MealQuestionStore,
    private readonly queues: QueueManager,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FoodChatService.name);
  }

  async markExpecting(userId: string): Promise<void> {
    await this.redis.set(this.expectingKey(userId), '1', 'EX', EXPECTING_LOG_TTL_SECONDS);
  }

  async isExpecting(userId: string): Promise<boolean> {
    return (await this.redis.get(this.expectingKey(userId))) !== null;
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
      const confirmed = await this.confirmRecent(userId);
      if (confirmed) return confirmed;
    }
    const mentioned = mealSlotsInText(text);
    const stated = mentioned.length === 1 ? mentioned[0] : undefined;
    const yesterday = mentionsYesterday(text);
    const { drafts, needsClarification } = await this.foods.draftsFromText(userId, { text }, now, {
      ...(stated ? { fallbackMeal: stated } : {}),
      ...(queried ? { queried } : {}),
      ...(yesterday ? { yesterday: true } : {}),
      plan: planForPrompt(plan),
    });
    if (drafts.length === 0) {
      return { status: 'ASKED', messages: [needsClarification ?? msg.FOOD_CLARIFICATION_FALLBACK] };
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
            {
              factsOnly,
              ...(yesterday
                ? { date: addDays((await this.foods.day(userId, undefined, now)).today, -1) }
                : {}),
            },
          )
        : { status: 'LOGGED' as const, messages: [] };
    const questions: string[] = [];
    for (const draft of drafts.filter((d) => !d.mealStated)) {
      questions.push(...(await this.askMeal(userId, draft, now)).messages);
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
    if (!draft.mealStated) return this.askMeal(userId, draft, now);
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
          ? await this.completePhoto(userId, draft.id, meal, draft.items, draft.energyKcal, now)
          : await this.finish(userId, draft.id, meal, draft.items, 'TEXT', now)
        : null;
    const next = await this.nextQuestion(userId);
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
    const reply = await this.finish(userId, draft.id, draft.meal, draft.items, draft.source, now);
    const next = head?.logId === logId ? await this.nextQuestion(userId) : null;
    return [assumedMealNote(draft.meal), ...reply.messages, ...(next ? [next] : [])];
  }

  async answerPhotoCheck(
    userId: string,
    text: string,
    now: Date = new Date(),
  ): Promise<FoodChatReply | null> {
    const logId = await this.redis.get(this.photoCheckKey(userId));
    if (!logId) return null;
    const draft = await this.foods.find(userId, logId);
    if (!draft) {
      await this.redis.del(this.photoCheckKey(userId));
      return null;
    }
    const t = fold(text).trim();
    if (
      /^(sim|s|isso|isso mesmo|ta certo|esta certo|certo|exato|correto|pode registrar)\b/.test(t)
    ) {
      await this.redis.del(this.photoCheckKey(userId));
      return this.finish(userId, draft.id, draft.meal, draft.items, 'PHOTO', now);
    }
    if (/\b(nao comi|apaga|desconsidera|cancela|esquece)\b/.test(t)) {
      await this.redis.del(this.photoCheckKey(userId));
      await this.foods.remove(userId, draft.id);
      return { status: 'LOGGED', messages: [msg.PHOTO_CHECK_DISCARDED_MESSAGE] };
    }
    const reading = await this.foods.readText(userId, { text }, now, {
      previous: {
        meal: draft.meal,
        items: draft.items.map((i) => ({ label: i.label, grams: i.grams })),
      },
    });
    if (reading.items.length === 0) return null;
    await this.redis.del(this.photoCheckKey(userId));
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
    { factsOnly = false }: FoodVoice = {},
  ): Promise<FoodChatReply | null> {
    const today = (await this.foods.day(userId, undefined, now)).today;
    const date = target.yesterday ? addDays(today, -1) : today;
    const lastId = await this.redis.get(this.lastKey(userId));
    const lastChat = async () =>
      (lastId ? await this.foods.find(userId, lastId) : null) ??
      (await this.foods.latestLog(userId, today));
    const previous =
      target.meal || target.yesterday
        ? ((await this.foods.latestLog(userId, date, target.meal ?? undefined)) ??
          (target.yesterday ? null : await lastChat()))
        : await lastChat();
    if (!previous) return null;

    const reading = await this.foods.readText(userId, { text }, now, {
      previous: {
        meal: previous.meal,
        items: previous.items.map((i) => ({ label: i.label, grams: i.grams })),
      },
    });
    if (reading.discard) {
      await this.foods.remove(userId, previous.id);
      if (lastId === previous.id) await this.redis.del(this.lastKey(userId));
      const day = await this.foods.day(userId, undefined, now);
      return {
        status: 'LOGGED',
        messages: [
          foodLogRemovedMessage({
            meal: previous.meal,
            day: {
              totals: day.totals,
              targetKcal: day.targets ? targetKcal(day.targets) : null,
              targetProteinG: day.targets?.proteinG ?? null,
            },
            otherDay: previous.loggedOn !== today,
          }),
        ],
      };
    }
    if (reading.items.length === 0) {
      return {
        status: 'ASKED',
        messages: [reading.needsClarification ?? msg.FOOD_CLARIFICATION_FALLBACK],
      };
    }
    const items = asLogItems(reading.items);
    const fixedMeal = reading.meal ?? previous.meal;
    await this.foods.replaceItems(userId, previous.id, fixedMeal, items);
    await this.redis.set(this.lastKey(userId), previous.id, 'EX', LAST_LOG_TTL_SECONDS);
    return this.reply(userId, previous.id, fixedMeal, items, 'TEXT', now, {
      corrected: true,
      date: previous.loggedOn,
      factsOnly,
    });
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
    await this.redis.set(
      this.queryKey(userId),
      JSON.stringify(items.map((item) => ({ label: item.label, grams: item.grams }))),
      'EX',
      QUERY_TTL_SECONDS,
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

  private async askMeal(userId: string, draft: ChatFoodDraft, now: Date): Promise<FoodChatReply> {
    const [day, plan] = await Promise.all([
      this.foods.day(userId, undefined, now),
      this.foods.activePlan(userId),
    ]);
    const choices = mealChoices(
      plan?.meals.map((meal) => meal.slot) ?? [],
      day.logs.filter((log) => log.confirmed).map((log) => log.meal),
    );
    const position = await this.questions.push(userId, { logId: draft.logId, choices });
    const job: FollowUpJob = { kind: 'MEAL_ANSWER_TIMEOUT', userId, logId: draft.logId };
    await this.queues.enqueue(QUEUE.studentFollowUp, 'meal-answer-timeout', job, {
      jobId: `meal-answer-timeout_${draft.logId}`,
      delay: MEAL_ANSWER_TIMEOUT_MS,
    });
    await this.redis.del(this.queryKey(userId));
    const labels = draft.items.map((item) => item.label);
    return {
      status: 'ASKED',
      messages: [
        position === 1 ? mealQuestionMessage(labels, choices) : queuedMealQuestionMessage(labels),
      ],
    };
  }

  private async nextQuestion(userId: string): Promise<string | null> {
    const [head] = await this.questions.open(userId);
    const draft = head ? await this.foods.find(userId, head.logId) : null;
    return head && draft
      ? mealQuestionMessage(
          draft.items.map((item) => item.label),
          head.choices,
        )
      : null;
  }

  private async confirmRecent(userId: string): Promise<FoodChatReply | null> {
    const [head] = await this.questions.open(userId);
    const logId = head?.logId ?? (await this.redis.get(this.justLoggedKey(userId)));
    const log = logId ? await this.foods.find(userId, logId) : null;
    if (!log) return null;
    if (head) {
      return {
        status: 'ASKED',
        messages: [
          mealQuestionMessage(
            log.items.map((item) => item.label),
            head.choices,
          ),
        ],
      };
    }
    return { status: 'LOGGED', messages: [alreadyLoggedMessage(log.meal)] };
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
      await this.redis.set(this.photoCheckKey(userId), logId, 'EX', PHOTO_CHECK_TTL_SECONDS);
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
    source: 'TEXT' | 'PHOTO',
    now: Date,
    options: { date?: string } = {},
  ): Promise<FoodChatReply> {
    return this.finishAll(userId, [{ logId, meal, items }], source, now, options);
  }

  private async finishAll(
    userId: string,
    logs: ReadonlyArray<{ logId: string; meal: MealSlot; items: FoodLogItem[] }>,
    source: 'TEXT' | 'PHOTO',
    now: Date,
    options: { date?: string } & FoodVoice = {},
  ): Promise<FoodChatReply> {
    for (const log of logs) {
      await this.foods.confirm(userId, log.logId, { meal: log.meal, items: log.items });
    }
    const lastId = logs[logs.length - 1]?.logId;
    if (lastId) {
      await this.redis.set(this.lastKey(userId), lastId, 'EX', LAST_LOG_TTL_SECONDS);
      await this.redis.set(this.justLoggedKey(userId), lastId, 'EX', JUST_LOGGED_TTL_SECONDS);
    }
    await this.redis.del(this.expectingKey(userId), this.queryKey(userId));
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
    source: 'TEXT' | 'PHOTO',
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
    const raw = await this.redis.get(this.queryKey(userId));
    if (!raw) return null;
    try {
      const parsed = JSON.parse(raw) as { label: string; grams: number }[];
      return Array.isArray(parsed) && parsed.length > 0 ? parsed.slice(0, 20) : null;
    } catch {
      return null;
    }
  }

  private expectingKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'expecting');
  }

  private justLoggedKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'just-logged');
  }

  private async plannedKcal(userId: string, meal: MealSlot, now: Date): Promise<number | null> {
    const [day, plan] = await Promise.all([
      this.foods.day(userId, undefined, now),
      this.foods.activePlan(userId),
    ]);
    const share = plan?.meals.find((m) => m.slot === meal)?.energyShare;
    return share && day.targets ? Math.round(share * targetKcal(day.targets)) : null;
  }

  private photoCheckKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'photo-check');
  }

  private lastKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'last');
  }

  private queryKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'query');
  }
}
