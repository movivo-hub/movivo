import { Inject, Injectable } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  MEAL_SLOT_LABELS,
  mealSlotSchema,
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
  foodLogMessage,
  foodLogRemovedMessage,
  foodQueryMessage,
  photoLooksImplausible,
  photoPortionCheckMessage,
  waterMessage,
} from '../nutrition/food-chat';
import { FoodLogService, type FoodReading, type PhotoInput } from '../nutrition/food-log.service';
import { targetKcal, trackedSlots } from '../nutrition/meal-routine';
import { addDays } from '../planning/calc/week-planner';
import { StudentStateReader } from '../student-state/student-state.reader';
import { addWaterToDay } from '../training/daily-check-in';
import * as msg from './messages';
import { mealSlotFromText, mentionsYesterday } from './meal-words';
import { fold, healthRecords } from '../planning/tasks/common';

export const PENDING_MEAL_TTL_SECONDS = 3 * 3_600;
const LAST_LOG_TTL_SECONDS = 2 * 3_600;
const PHOTO_CHECK_TTL_SECONDS = 6 * 3_600;
const QUERY_TTL_SECONDS = 30 * 60;

export function asMealSlot(raw: string | null): MealSlot | null {
  return (mealSlotSchema.options as readonly string[]).includes(raw ?? '')
    ? (raw as MealSlot)
    : null;
}

export interface FoodChatReply {
  status: 'LOGGED' | 'ASKED' | 'ANSWERED';
  messages: string[];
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

export function outsideTable(items: readonly FoodLogItem[]): {
  estimatedLabels: string[];
  unmatchedLabels: string[];
} {
  return {
    estimatedLabels: items.filter((item) => item.estimatedPer100g).map((item) => item.label),
    unmatchedLabels: items
      .filter((item) => item.foodItemId === null && !item.estimatedPer100g)
      .map((item) => item.label),
  };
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
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FoodChatService.name);
  }

  async markPending(userId: string, slot: MealSlot): Promise<void> {
    await this.redis.set(this.pendingKey(userId), slot, 'EX', PENDING_MEAL_TTL_SECONDS);
  }

  async logText(userId: string, text: string, now: Date = new Date()): Promise<FoodChatReply> {
    const [pendingMeal, plan, queried] = await Promise.all([
      this.pendingMeal(userId),
      this.foods.activePlan(userId),
      this.queried(userId),
    ]);
    const stated = mealSlotFromText(text);
    const yesterday = mentionsYesterday(text);
    const draft = await this.foods.draftFromText(
      userId,
      { text, ...(stated ? { meal: stated } : {}) },
      now,
      {
        ...(pendingMeal && !stated ? { pendingMeal } : {}),
        ...(queried ? { queried } : {}),
        ...(yesterday ? { yesterday: true } : {}),
        plan: planForPrompt(plan),
      },
    );
    if (draft.items.length === 0) {
      await this.foods.remove(userId, draft.logId);
      return {
        status: 'ASKED',
        messages: [draft.needsClarification ?? msg.FOOD_CLARIFICATION_FALLBACK],
      };
    }
    return this.finish(userId, draft.logId, draft.meal, asLogItems(draft.items), 'TEXT', now, {
      ...(yesterday
        ? { date: addDays((await this.foods.day(userId, undefined, now)).today, -1) }
        : {}),
    });
  }

  async logPhoto(
    userId: string,
    photo: PhotoInput,
    caption: string | null,
    now: Date = new Date(),
  ): Promise<FoodChatReply> {
    const meal = mealSlotFromText(caption) ?? (await this.pendingMeal(userId));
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
    if (
      photoLooksImplausible({
        meal: draft.meal,
        energyKcal: draft.totals.energyKcal,
        plannedKcal: await this.plannedKcal(userId, draft.meal, now),
      })
    ) {
      await this.redis.set(this.photoCheckKey(userId), draft.logId, 'EX', PHOTO_CHECK_TTL_SECONDS);
      return {
        status: 'ASKED',
        messages: [
          photoPortionCheckMessage({
            meal: draft.meal,
            items: draft.items,
            energyKcal: draft.totals.energyKcal,
          }),
        ],
      };
    }
    return this.finish(userId, draft.logId, draft.meal, asLogItems(draft.items), 'PHOTO', now);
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
    const fixedMeal = target.meal ?? reading.meal;
    await this.foods.replaceItems(userId, previous.id, fixedMeal, items);
    await this.redis.set(this.lastKey(userId), previous.id, 'EX', LAST_LOG_TTL_SECONDS);
    return this.reply(userId, previous.id, fixedMeal, items, 'TEXT', now, {
      corrected: true,
      date: previous.loggedOn,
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
          ...outsideTable(items),
        }),
      ],
    };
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
    await this.foods.confirm(userId, logId, { meal, items });
    await this.redis.set(this.lastKey(userId), logId, 'EX', LAST_LOG_TTL_SECONDS);
    await this.redis.del(this.pendingKey(userId), this.queryKey(userId));
    return this.reply(userId, logId, meal, items, source, now, { corrected: false, ...options });
  }

  private async reply(
    userId: string,
    logId: string,
    meal: MealSlot,
    items: FoodLogItem[],
    source: 'TEXT' | 'PHOTO',
    now: Date,
    options: { corrected: boolean; date?: string },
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
    const outside = outsideTable(items);
    if (outside.estimatedLabels.length > 0) {
      const noteKey = this.keys.forUser(userId, 'food', 'table-note', day.date);
      const first = (await this.redis.set(noteKey, '1', 'EX', 36 * 3600, 'NX')) !== null;
      if (!first) outside.estimatedLabels = [];
    }
    const allergenHit = await this.allergenIn(userId, items, now);

    const comment = await this.comment(userId, now, {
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
      unmatchedItems: outside.unmatchedLabels.length,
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
      ...outside,
      otherDay,
    });
    const logged = options.corrected ? `Corrigido! ${text}` : text;
    return {
      status: 'LOGGED',
      messages: allergenHit ? [msg.allergenLoggedMessage(allergenHit), logged] : [logged],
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

  private async pendingMeal(userId: string): Promise<MealSlot | null> {
    const raw = await this.redis.get(this.pendingKey(userId));
    return asMealSlot(raw);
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

  private pendingKey(userId: string) {
    return this.keys.forUser(userId, 'meal-log', 'pending');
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
