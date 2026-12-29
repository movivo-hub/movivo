import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import {
  MEAL_SLOT_LABELS,
  personaOf,
  type MealSlot,
  type NutritionPlanStructure,
  type PlannedMeal,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import { WHATSAPP_BUBBLE_SEPARATOR } from '../jobs/whatsapp-outbound.contract';
import { mealTarget, menuDayKcal } from '../planning/calc/menu';
import { FoodCandidatesService } from '../nutrition/food-candidates.service';
import { FoodLogService } from '../nutrition/food-log.service';
import {
  ADAPT_ENERGY_TOLERANCE,
  type MealAdaptInput,
  type MealAdaptOutput,
} from '../nutrition/meal-adapt-task';
import { mealAdaptTaskFor } from '../nutrition/meal-adapt-variants';
import { trackedSlots } from '../nutrition/meal-routine';
import { shoppingListMessage, type ShoppingRequest } from '../nutrition/shopping-list';
import { type RecipeInput, type RecipeOutput } from '../nutrition/recipe-task';
import { recipeTaskFor } from '../nutrition/recipe-variants';
import { StudentStateReader } from '../student-state/student-state.reader';
import { mealByClock, plannedSlot } from './meal-clock';
import { macroLine, recipeGaps, recipeReply, recipeScore, recipeTarget } from './recipe-reply';
import * as msg from './messages';

export interface MealCoachRequest {
  userId: string;
  text: string;
  slot: MealSlot | null;
  avoid: string | null;
  pantry: string | null;
  dietaryRestrictions: string[];
  timezone: string | null;
  now: Date;
}

export interface MealCoachReply {
  status: 'ASKED' | 'ANSWERED' | 'INFORMED';
  reply: string;
}

export interface RecipeRequest {
  userId: string;
  text: string;
  dish: string | null;
  slot: MealSlot | null;
  pantry: string | null;
  dietaryRestrictions: string[];
  timezone: string | null;
  now: Date;
}

const ADAPT_ATTEMPTS = 2;
const RECIPE_ATTEMPTS = 3;

const num = (n: number) => Math.round(n).toLocaleString('pt-BR');

@Injectable()
export class MealCoachService {
  constructor(
    private readonly foods: FoodLogService,
    private readonly candidates: FoodCandidatesService,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly flags: BehaviorFlagsReader,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MealCoachService.name);
  }

  async handle(request: MealCoachRequest): Promise<MealCoachReply> {
    const { userId, now } = request;
    const context = await this.context(request);
    if ('reply' in context) return context;
    const { meal, target, day, tastes } = context;
    const input: MealAdaptInput = {
      message: request.text,
      meal: {
        slot: meal.slot,
        label: MEAL_SLOT_LABELS[meal.slot],
        targetKcal: Math.round(target.energyKcal),
        targetProteinG: meal.proteinG,
        options: (meal.options ?? []).map((option) => ({
          title: option.title,
          items: option.items.map((item) => ({
            name: item.name,
            grams: item.grams,
            swaps: item.swaps.map((swap) => swap.name),
          })),
        })),
      },
      day,
      pantry: request.pantry,
      avoid: request.avoid,
      dietaryRestrictions: request.dietaryRestrictions,
      dislikedFoods: tastes.dislikedFoods?.slice(0, 700) ?? null,
      allergies: tastes.allergenTerms.slice(0, 20),
      previousIssue: null,
    };

    const sources = this.sources(userId, now);
    const persona = await this.persona(userId, now);
    let issue: string | null = null;
    const task = mealAdaptTaskFor((await this.flags.current()).conversationQuality);
    let fallback: MealCoachReply = {
      status: 'INFORMED',
      reply: msg.mealFromPlanMessage(input.meal.label, input.meal.options),
    };
    for (let attempt = 0; attempt < ADAPT_ATTEMPTS; attempt += 1) {
      let output: MealAdaptOutput;
      try {
        output = (
          await this.runner.run(
            task,
            { ...input, previousIssue: issue },
            { userId, sources, persona },
          )
        ).output;
      } catch (error) {
        if (!(error instanceof AgentTaskError)) throw error;
        this.logger.warn(
          { userId, taskId: error.taskId },
          'orientação de refeição sem saída válida',
        );
        return fallback;
      }
      if (output.action === 'ASK_PANTRY' || !output.meal) {
        return { status: 'ASKED', reply: output.reply };
      }
      const estimate = await this.foods.estimate(userId, output.meal.items);
      const kcal = estimate.totals.energyKcal;
      const off = Math.abs(kcal - input.meal.targetKcal) / input.meal.targetKcal;
      const list = estimate.items.map((item) => `- ${item.grams} g de ${item.label}`).join('\n');
      fallback = {
        status: 'ANSWERED',
        reply: [output.reply, list, msg.MEAL_SUGGESTION_UNCOUNTED_NOTE].join(
          WHATSAPP_BUBBLE_SEPARATOR,
        ),
      };
      if (estimate.totals.unmatchedItems > 0) {
        issue = `${estimate.totals.unmatchedItems} item(ns) que a tabela de alimentos não reconheceu: use nomes de tabela (ex.: "pão francês", "queijo minas frescal")`;
      } else if (off > ADAPT_ENERGY_TOLERANCE && attempt === 0) {
        issue = `a refeição montada tem ${num(kcal)} kcal e a meta é ${num(input.meal.targetKcal)} kcal: ajuste as quantidades`;
      } else {
        const totals = `≈ ${num(kcal)} kcal · ${num(estimate.totals.proteinG)} g de proteína · ${num(estimate.totals.carbsG)} g de carboidrato · ${num(estimate.totals.fatG)} g de gordura`;
        return {
          status: 'ANSWERED',
          reply: [output.reply, `${list}\n${totals}`].join(WHATSAPP_BUBBLE_SEPARATOR),
        };
      }
    }
    this.logger.warn({ userId }, 'orientação de refeição entregue sem os totais');
    return fallback;
  }

  async recipe(request: RecipeRequest): Promise<MealCoachReply> {
    const { userId, now } = request;
    const context = await this.context(request);
    if ('reply' in context) return context;
    const { plan, meal, day, tastes } = context;
    const target = recipeTarget(meal, plan, context.target.energyKcal);
    const input: RecipeInput = {
      message: request.text,
      dish: request.dish,
      pantry: request.pantry,
      meal: {
        slot: meal.slot,
        label: MEAL_SLOT_LABELS[meal.slot],
        target,
        options: (meal.options ?? []).map((option) => ({
          title: option.title,
          items: option.items.map((item) => ({ name: item.name, grams: item.grams })),
        })),
      },
      day,
      dietaryRestrictions: request.dietaryRestrictions,
      dislikedFoods: tastes.dislikedFoods?.slice(0, 700) ?? null,
      allergies: tastes.allergenTerms.slice(0, 20),
      previousIssue: null,
    };
    const sources = this.sources(userId, now);
    const persona = await this.persona(userId, now);
    const task = recipeTaskFor((await this.flags.current()).conversationQuality);
    let issue: string | null = null;
    let best: { score: number; reply: string } | null = null;
    for (let attempt = 0; attempt < RECIPE_ATTEMPTS; attempt += 1) {
      let output: RecipeOutput;
      try {
        output = (
          await this.runner.run(
            task,
            { ...input, previousIssue: issue },
            { userId, sources, persona },
          )
        ).output;
      } catch (error) {
        if (!(error instanceof AgentTaskError)) throw error;
        this.logger.warn({ userId, taskId: error.taskId }, 'receita sem saída válida');
        break;
      }
      if (output.action === 'ASK' || !output.recipe) {
        return { status: 'ASKED', reply: output.reply };
      }
      const estimate = await this.foods.estimate(
        userId,
        output.recipe.ingredients.map((item) => ({ label: item.label, grams: item.grams })),
      );
      if (estimate.totals.unmatchedItems > 0) {
        issue = `${estimate.totals.unmatchedItems} ingrediente(s) sem correspondência na base de alimentos: use nomes comuns com o preparo (ex.: "patinho moído cozido", "abóbora cabotiá cozida")`;
        continue;
      }
      const portion = estimate.totals;
      const gaps = recipeGaps(portion, target);
      const reply = recipeReply(output, portion, target, MEAL_SLOT_LABELS[meal.slot], gaps);
      const score = recipeScore(portion, target);
      if (!best || score < best.score) best = { score, reply };
      if (gaps.length === 0) return { status: 'ANSWERED', reply };
      issue = `por porção deu ${macroLine(portion)}; o alvo de ${MEAL_SLOT_LABELS[meal.slot].toLowerCase()} é ${macroLine(target)}. Ajuste para chegar mais perto: ${gaps.join('; ')}`;
    }
    if (best) {
      this.logger.warn({ userId }, 'receita entregue fora da faixa da refeição');
      return { status: 'ANSWERED', reply: best.reply };
    }
    return { status: 'INFORMED', reply: msg.RECIPE_FAILED_MESSAGE };
  }

  async shoppingList(userId: string, request: ShoppingRequest): Promise<MealCoachReply | null> {
    const plan = await this.foods.activePlan(userId);
    if (!plan) return { status: 'INFORMED', reply: msg.NO_NUTRITION_PLAN_MESSAGE };
    const items = plan.meals.flatMap(({ options = [] }) => options.flatMap((o) => o.items));
    const foods = await this.candidates.byIds(items.map((item) => item.foodId));
    const categories = new Map(foods.map((food) => [food.id, food.category]));
    const reply = shoppingListMessage(plan.meals, categories, request);
    return reply ? { status: 'INFORMED', reply } : null;
  }

  private async context(request: MealCoachRequest | RecipeRequest): Promise<
    | MealCoachReply
    | {
        plan: NutritionPlanStructure;
        meal: PlannedMeal;
        target: { energyKcal: number };
        day: MealAdaptInput['day'];
        tastes: { dislikedFoods: string | null; allergenTerms: string[] };
      }
  > {
    const { userId, now } = request;
    const plan = await this.foods.activePlan(userId);
    if (!plan) return { status: 'INFORMED', reply: msg.NO_NUTRITION_PLAN_MESSAGE };
    const slots = plan.meals.map((m) => m.slot);
    const slot = request.slot
      ? plannedSlot(request.slot, slots)
      : mealByClock(slots, now, request.timezone);
    const meal = plan.meals.find((m) => m.slot === slot);
    if (!meal) {
      return {
        status: 'ASKED',
        reply: msg.askMealMessage(plan.meals.map((m) => MEAL_SLOT_LABELS[m.slot])),
      };
    }
    const foodDay = await this.foods.day(userId, undefined, now);
    const loggedSlots = new Set(foodDay.logs.filter((l) => l.confirmed).map((l) => l.meal));
    const order = trackedSlots(plan);
    const laterMeals = order
      .slice(order.indexOf(meal.slot) + 1)
      .filter((s) => !loggedSlots.has(s))
      .map((s) => MEAL_SLOT_LABELS[s]);
    const targets = foodDay.targets;
    return {
      plan,
      meal,
      target: mealTarget(meal, menuDayKcal(plan)),
      day: {
        dayType: foodDay.dayType,
        strategy: plan.strategy,
        targetEnergyMinKcal: targets?.energyKcal.min ?? 0,
        targetEnergyMaxKcal: targets?.energyKcal.max ?? 0,
        targetProteinG: targets?.proteinG ?? 0,
        consumedKcal: foodDay.totals.energyKcal,
        consumedProteinG: foodDay.totals.proteinG,
        laterMeals,
      },
      tastes: await this.candidates.preferencesOf(userId),
    };
  }

  private async persona(userId: string, now: Date) {
    const read = await this.state.read(userId, ['identity'], now);
    return personaOf(
      (read.slices.identity as { biologicalSex?: string | null } | undefined)?.biologicalSex,
    );
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }
}
