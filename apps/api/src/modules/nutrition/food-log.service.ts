import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gte, lte } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import {
  FOOD_AI_CATEGORY,
  type ConfirmFoodLogRequest,
  type EstimatedNutrients,
  type FoodDay,
  type FoodDraftItem,
  type FoodLogDraft,
  type FoodLogItem,
  type InterpretFoodTextRequest,
  type ManualFoodLogRequest,
  type MealSlot,
  type NutrientTotals,
  type NutritionPlanStructure,
} from '@movivo/shared';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { foodLogs, nutritionPlans, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { FoodCatalogService, type FoodMatch } from '../catalog/foods/food-catalog.service';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { localParts } from '../training/eligibility';
import { trainingDatesOf } from '../training/training-day';
import { todayIn } from '../planning/plan-generation.service';
import { USUAL_DAYS, eatenLately } from './eaten-lately';
import { foodLogTask, type FoodLogInput, type FoodLogOutput } from './food-log-task';
import { foodResolveTask } from './food-resolve-task';
import { mealPhotoTask } from '../vision/vision-tasks';
import { closestMeal } from './meal-routine';
import { loadRaceDays, targetsForDay } from '../races/race-day';

const NO_CONTEXT = {
  methodology: async () => ({ text: '', versions: {} }),
  state: async () => ({ slices: {}, version: 0 }),
};

const USUAL_MEALS = 150;

function shiftDay(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export type FoodTextContext = Partial<Pick<FoodLogInput, 'plan' | 'previous' | 'queried'>> & {
  yesterday?: boolean;
  fallbackMeal?: MealSlot;
};

export type ChatFoodDraft = FoodLogDraft & { mealStated: boolean };

export interface ChatFoodDrafts {
  drafts: ChatFoodDraft[];
  needsClarification: string | null;
}

export type InterpretedItem = Pick<FoodLogItem, 'label' | 'grams' | 'portionSource'>;

export interface FoodReading {
  meal: MealSlot | null;
  items: FoodDraftItem[];
  totals: NutrientTotals;
  needsClarification: string | null;
  discard: boolean;
  repeated: boolean;
}

export interface PhotoInput {
  mediaType: 'image/jpeg' | 'image/png' | 'image/webp';
  base64: string;
}

@Injectable()
export class FoodLogService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly foods: FoodCatalogService,
    private readonly events: DomainEventRecorder,
    private readonly outbox: OutboxRelay,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FoodLogService.name);
  }

  async draftFromText(
    userId: string,
    request: InterpretFoodTextRequest,
    now: Date = new Date(),
    context: FoodTextContext = {},
  ): Promise<ChatFoodDraft> {
    const { today, localTime, output } = await this.interpretText(userId, request, now, context);
    const loggedOn = context.yesterday ? shiftDay(today, -1) : today;
    const stated = request.meal ?? output.entries[0]?.meal ?? null;
    const draft = await this.saveDraft(
      userId,
      stated ?? (await this.closestPlannedMeal(userId, localTime)),
      output.entries.flatMap((entry) => entry.items),
      'TEXT',
      loggedOn,
      output.needsClarification,
    );
    return { ...draft, mealStated: stated !== null };
  }

  async draftsFromText(
    userId: string,
    request: InterpretFoodTextRequest,
    now: Date = new Date(),
    context: FoodTextContext = {},
  ): Promise<ChatFoodDrafts> {
    const { today, localTime, output } = await this.interpretText(userId, request, now, context);
    const loggedOn = context.yesterday ? shiftDay(today, -1) : today;
    const single = output.entries.length === 1;
    const drafts: ChatFoodDraft[] = [];
    for (const entry of output.entries.filter((e) => e.items.length > 0)) {
      const stated = entry.meal ?? (single ? (request.meal ?? context.fallbackMeal ?? null) : null);
      const draft = await this.saveDraft(
        userId,
        stated ?? (await this.closestPlannedMeal(userId, localTime)),
        entry.items,
        'TEXT',
        loggedOn,
        null,
      );
      drafts.push({ ...draft, mealStated: stated !== null });
    }
    return { drafts, needsClarification: output.needsClarification };
  }

  async readText(
    userId: string,
    request: InterpretFoodTextRequest,
    now: Date = new Date(),
    context: FoodTextContext = {},
  ): Promise<FoodReading> {
    const { output } = await this.interpretText(userId, request, now, context);
    const items = await this.match(
      userId,
      output.entries.flatMap((entry) => entry.items),
    );
    return {
      meal: output.entries[0]?.meal ?? null,
      items,
      totals: await this.foods.totals(items),
      needsClarification: output.needsClarification,
      discard: output.discard === true,
      repeated: output.repeated === true,
    };
  }

  async readPhoto(
    userId: string,
    photo: PhotoInput,
    options: { meal?: MealSlot; caption?: string } = {},
    now: Date = new Date(),
  ): Promise<FoodReading | null> {
    const seen = await this.interpretPhoto(userId, photo, options, now);
    if (!seen) return null;
    const items = await this.match(userId, seen.items);
    return {
      meal: seen.meal,
      items,
      totals: await this.foods.totals(items),
      needsClarification: null,
      discard: false,
      repeated: false,
    };
  }

  private async interpretText(
    userId: string,
    request: InterpretFoodTextRequest,
    now: Date,
    context: FoodTextContext,
  ): Promise<{ today: string; localTime: string; output: FoodLogOutput }> {
    const { today, localTime } = await this.clock(userId, now);
    const run = await this.runner.run(
      foodLogTask,
      {
        text: request.text,
        mealHint: request.meal ?? null,
        ...(context.plan ? { plan: context.plan } : {}),
        ...(context.previous ? { previous: context.previous } : {}),
        ...(context.queried ? { queried: context.queried } : {}),
        ...(await this.eatenLately(userId, today)),
      },
      { userId, sources: NO_CONTEXT },
    );
    return { today, localTime, output: run.output };
  }

  private async eatenLately(userId: string, today: string) {
    const meals = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ loggedOn: foodLogs.loggedOn, meal: foodLogs.meal, items: foodLogs.items })
        .from(foodLogs)
        .where(
          and(
            eq(foodLogs.userId, userId),
            eq(foodLogs.confirmed, true),
            gte(foodLogs.loggedOn, shiftDay(today, -USUAL_DAYS)),
          ),
        )
        .orderBy(desc(foodLogs.createdAt))
        .limit(USUAL_MEALS),
    );
    return eatenLately(
      meals.map((meal) => ({ ...meal, meal: meal.meal as MealSlot })),
      today,
      shiftDay(today, -1),
    );
  }

  async draftFromPhoto(
    userId: string,
    photo: PhotoInput,
    options: { meal?: MealSlot; caption?: string } = {},
    now: Date = new Date(),
  ): Promise<ChatFoodDraft> {
    const seen = await this.interpretPhoto(userId, photo, options, now);
    if (!seen) {
      throw new BadRequestException(
        'Não identificamos comida nesta foto. Tente outra ou descreva a refeição.',
      );
    }
    const draft = await this.saveDraft(userId, seen.meal, seen.items, 'PHOTO', seen.today, null);
    return { ...draft, mealStated: options.meal !== undefined };
  }

  private async interpretPhoto(
    userId: string,
    photo: PhotoInput,
    options: { meal?: MealSlot; caption?: string },
    now: Date,
  ): Promise<{ today: string; meal: MealSlot; items: InterpretedItem[] } | null> {
    const { today, localTime } = await this.clock(userId, now);
    const run = await this.runner.run(
      mealPhotoTask,
      { mealHint: options.meal ?? null, caption: options.caption ?? null },
      {
        userId,
        sources: NO_CONTEXT,
        images: [{ type: 'image', mediaType: photo.mediaType, base64: photo.base64 }],
      },
    );
    if (run.output.notFood) return null;
    const meal = options.meal ?? (await this.closestPlannedMeal(userId, localTime));
    const items = run.output.items.map((item) => ({
      label: item.label,
      grams: Math.round(item.estimatedGrams),
      portionSource: 'ESTIMATED' as const,
    }));
    return { today, meal, items };
  }

  async confirm(userId: string, logId: string, request: ConfirmFoodLogRequest): Promise<void> {
    const totals = await this.foods.totals(request.items);
    await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [row] = await tx
        .update(foodLogs)
        .set({
          meal: request.meal,
          items: request.items,
          totals,
          confirmed: true,
          hunger: request.hunger ?? null,
        })
        .where(and(eq(foodLogs.id, logId), eq(foodLogs.userId, userId)))
        .returning({ id: foodLogs.id, loggedOn: foodLogs.loggedOn });
      if (!row) throw new NotFoundException();
      await this.events.record(tx, {
        userId,
        type: 'FoodLogged',
        payload: { foodLogId: row.id, loggedOn: row.loggedOn, meal: request.meal },
      });
    });
    await this.outbox.flushSoon();
  }

  async addManual(userId: string, request: ManualFoodLogRequest, now: Date = new Date()) {
    const { today } = await this.clock(userId, now);
    const loggedOn = request.loggedOn ?? today;
    if (loggedOn > today)
      throw new BadRequestException('Não dá para registrar refeição em data futura.');
    const totals = await this.foods.totals(request.items);
    const id = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [row] = await tx
        .insert(foodLogs)
        .values({
          userId,
          loggedOn,
          meal: request.meal,
          items: request.items,
          totals,
          source: 'MANUAL',
          confirmed: true,
          hunger: request.hunger ?? null,
        })
        .returning({ id: foodLogs.id });
      if (!row) throw new Error('falha ao registrar a refeição');
      await this.events.record(tx, {
        userId,
        type: 'FoodLogged',
        payload: { foodLogId: row.id, loggedOn, meal: request.meal },
      });
      return row.id;
    });
    await this.outbox.flushSoon();
    return { id };
  }

  async replaceItems(
    userId: string,
    logId: string,
    meal: MealSlot,
    items: FoodLogItem[],
  ): Promise<NutrientTotals> {
    const totals = await this.foods.totals(items);
    const updated = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .update(foodLogs)
        .set({ meal, items, totals })
        .where(and(eq(foodLogs.id, logId), eq(foodLogs.userId, userId)))
        .returning({ id: foodLogs.id }),
    );
    if (updated.length === 0) throw new NotFoundException();
    return totals;
  }

  async estimate(
    userId: string,
    items: readonly { label: string; grams: number }[],
  ): Promise<{ items: FoodLogItem[]; totals: NutrientTotals }> {
    const matched = await this.match(
      userId,
      items.map((item) => ({ ...item, portionSource: 'ESTIMATED' as const })),
    );
    const logItems: FoodLogItem[] = matched.map(({ matchedName: _name, ...rest }) => rest);
    return { items: logItems, totals: await this.foods.totals(logItems) };
  }

  async match(userId: string, items: readonly InterpretedItem[]): Promise<FoodDraftItem[]> {
    const matched: FoodDraftItem[] = [];
    const pending: { position: number; label: string; candidates: FoodMatch[] }[] = [];
    const best = await this.foods.bestMatches(items.map((item) => item.label));
    for (const [position, item] of items.entries()) {
      const found = best[position];
      matched.push({
        foodItemId: found?.id ?? null,
        label: item.label,
        grams: item.grams,
        portionSource: item.portionSource,
        matchedName: found?.name ?? null,
        ...(found?.category === FOOD_AI_CATEGORY
          ? {
              estimatedPer100g: {
                energyKcal: found.per100g.energyKcal,
                proteinG: found.per100g.proteinG,
                carbsG: found.per100g.carbsG,
                fatG: found.per100g.fatG,
                fiberG: found.per100g.fiberG ?? 0,
              },
            }
          : {}),
      });
      if (!found) {
        pending.push({
          position,
          label: item.label,
          candidates: await this.foods.candidates(item.label, 10),
        });
      }
    }
    if (pending.length === 0) return matched;
    try {
      const run = await this.runner.run(
        foodResolveTask,
        {
          items: pending.map((p, index) => ({
            index,
            label: p.label,
            candidates: p.candidates.map((c) => ({
              id: c.id,
              name: c.name,
              energyKcalPer100g: Math.round(c.per100g.energyKcal),
            })),
          })),
        },
        { userId, sources: NO_CONTEXT },
      );
      for (const answer of run.output.items) {
        const target = pending[answer.index];
        const current = target ? matched[target.position] : undefined;
        if (!target || !current) continue;
        const chosen = target.candidates.find((c) => c.id === answer.foodItemId);
        if (chosen) {
          matched[target.position] = {
            ...current,
            foodItemId: chosen.id,
            matchedName: chosen.name,
          };
        } else if (answer.estimate) {
          const added = await this.addToTable(current.label, answer.estimate);
          matched[target.position] = {
            ...current,
            ...(added ? { foodItemId: added.id, matchedName: added.name } : {}),
            estimatedPer100g: answer.estimate,
          };
        }
      }
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn(
        { userId, taskId: error.taskId, items: pending.length },
        'alimentos fora da tabela sem resolução: seguem sem correspondência',
      );
    }
    return matched;
  }

  async activePlan(userId: string): Promise<NutritionPlanStructure | null> {
    const [plan] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ structure: nutritionPlans.structure })
        .from(nutritionPlans)
        .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE'))),
    );
    return plan?.structure ?? null;
  }

  async latestLog(userId: string, date: string, meal?: MealSlot) {
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: foodLogs.id,
          meal: foodLogs.meal,
          items: foodLogs.items,
          loggedOn: foodLogs.loggedOn,
        })
        .from(foodLogs)
        .where(
          and(
            eq(foodLogs.userId, userId),
            eq(foodLogs.loggedOn, date),
            eq(foodLogs.confirmed, true),
            ...(meal ? [eq(foodLogs.meal, meal)] : []),
          ),
        )
        .orderBy(asc(foodLogs.createdAt)),
    );
    const row = rows.at(-1);
    return row
      ? { id: row.id, meal: row.meal as MealSlot, items: row.items, loggedOn: row.loggedOn }
      : null;
  }

  async find(userId: string, logId: string) {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: foodLogs.id,
          meal: foodLogs.meal,
          items: foodLogs.items,
          loggedOn: foodLogs.loggedOn,
          source: foodLogs.source,
          confirmed: foodLogs.confirmed,
          totals: foodLogs.totals,
        })
        .from(foodLogs)
        .where(and(eq(foodLogs.id, logId), eq(foodLogs.userId, userId))),
    );
    return row
      ? {
          id: row.id,
          meal: row.meal as MealSlot,
          items: row.items,
          loggedOn: row.loggedOn,
          source: row.source === 'PHOTO' ? ('PHOTO' as const) : ('TEXT' as const),
          confirmed: row.confirmed,
          energyKcal: row.totals.energyKcal,
        }
      : null;
  }

  async remove(userId: string, logId: string): Promise<void> {
    const removed = await this.db.runAsSystem((tx) =>
      tx
        .delete(foodLogs)
        .where(and(eq(foodLogs.id, logId), eq(foodLogs.userId, userId)))
        .returning({ id: foodLogs.id }),
    );
    if (removed.length === 0) throw new NotFoundException();
  }

  async search(query: string) {
    const matches = await this.foods.search(query, 8);
    return matches.map((m) => ({ id: m.id, name: m.name, category: m.category }));
  }

  async day(userId: string, requested?: string, now: Date = new Date()): Promise<FoodDay> {
    return this.db.runAsUser(userId, 'USER', async (tx) => {
      const [user] = await tx
        .select({ name: users.name, timezone: users.timezone })
        .from(users)
        .where(eq(users.id, userId));
      const today = todayIn(user?.timezone ?? null, now);
      const date = requested ?? today;
      const [plan] = await tx
        .select({ structure: nutritionPlans.structure })
        .from(nutritionPlans)
        .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
      const dayType = (await trainingDatesOf(tx, userId, date)).has(date) ? 'TRAINING' : 'REST';
      const logs = await tx
        .select()
        .from(foodLogs)
        .where(
          and(
            eq(foodLogs.userId, userId),
            gte(foodLogs.loggedOn, date),
            lte(foodLogs.loggedOn, date),
          ),
        )
        .orderBy(asc(foodLogs.createdAt));
      const raceDay = plan
        ? ((await loadRaceDays(tx, userId, date, date)).get(date) ?? null)
        : null;
      const restDayNote = dayType === 'REST' && !raceDay ? plan?.structure.restDayNote : undefined;
      const confirmed = logs.filter((l) => l.confirmed);
      const sum = (pick: (t: (typeof logs)[number]['totals']) => number) =>
        Math.round(confirmed.reduce((s, l) => s + pick(l.totals), 0));
      return {
        firstName: user?.name?.trim().split(/\s+/)[0] ?? null,
        today,
        date,
        dayType,
        targets: plan ? targetsForDay(plan.structure, dayType, raceDay) : null,
        ...(restDayNote ? { restDayNote } : {}),
        logs: logs.map((l) => ({
          id: l.id,
          meal: l.meal as MealSlot,
          items: l.items,
          totals: l.totals,
          confirmed: l.confirmed,
        })),
        totals: {
          energyKcal: sum((t) => t.energyKcal),
          proteinG: sum((t) => t.proteinG),
          carbsG: sum((t) => t.carbsG),
          fatG: sum((t) => t.fatG),
          fiberG: sum((t) => t.fiberG),
        },
        hasPlan: Boolean(plan),
      };
    });
  }

  private async clock(userId: string, now: Date) {
    const [user] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.select({ timezone: users.timezone }).from(users).where(eq(users.id, userId)),
    );
    const tz = user?.timezone ?? 'America/Sao_Paulo';
    return {
      today: todayIn(tz, now),
      localTime: localParts(now, tz)?.time ?? '12:00',
    };
  }

  private async addToTable(label: string, estimate: EstimatedNutrients) {
    try {
      const added = await this.foods.addEstimated(label, estimate);
      if (added) {
        this.logger.info(
          { event: 'food_added_by_agent', food: added.name },
          'alimento fora da TACO incluído na base com composição estimada',
        );
      }
      return added;
    } catch (error) {
      this.logger.warn(
        { err: error instanceof Error ? error.message : 'erro' },
        'alimento estimado não entrou na base',
      );
      return null;
    }
  }

  private async closestPlannedMeal(userId: string, localTime: string): Promise<MealSlot> {
    const plan = await this.activePlan(userId);
    return closestMeal(localTime, plan?.meals.map((meal) => meal.slot) ?? []);
  }

  private async saveDraft(
    userId: string,
    meal: MealSlot,
    items: readonly InterpretedItem[],
    source: 'TEXT' | 'PHOTO',
    loggedOn: string,
    needsClarification: string | null,
  ): Promise<FoodLogDraft> {
    const matched = await this.match(userId, items);
    const logItems: FoodLogItem[] = matched.map(({ matchedName: _name, ...rest }) => rest);
    const totals = await this.foods.totals(logItems);
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .insert(foodLogs)
        .values({ userId, loggedOn, meal, items: logItems, totals, source, confirmed: false })
        .returning({ id: foodLogs.id }),
    );
    if (!row) throw new Error('falha ao gravar o rascunho');
    return { logId: row.id, meal, items: matched, totals, needsClarification };
  }
}
