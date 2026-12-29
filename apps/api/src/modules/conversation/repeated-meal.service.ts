import { Injectable } from '@nestjs/common';

import type { FoodDraftItem, FoodLogItem, MealSlot } from '@movivo/shared';

import { photoExtrasMessage } from '../nutrition/food-chat';
import { FoodLogService, type ChatFoodDraft } from '../nutrition/food-log.service';
import { extrasOf, sameFoods, sharesFoods } from '../nutrition/same-meal';
import { MealQuestionStore } from './meal-question.store';
import { MealTrailStore } from './meal-trail.store';

const EXTRA_WORTH_ASKING_KCAL = 50;

export type LogSource = 'TEXT' | 'PHOTO';

export interface StoredMeal {
  id: string;
  meal: MealSlot;
  items: FoodLogItem[];
  loggedOn: string;
}

export interface CorrectedMeal {
  meal: MealSlot;
  items: FoodLogItem[];
  toldAsRepeated: boolean;
}

export const asLogItems = (items: readonly FoodDraftItem[]): FoodLogItem[] =>
  items.map(({ matchedName: _matched, ...rest }) => rest);

@Injectable()
export class RepeatedMealService {
  constructor(
    private readonly foods: FoodLogService,
    private readonly questions: MealQuestionStore,
    private readonly trail: MealTrailStore,
  ) {}

  async justLogged(userId: string, draft: ChatFoodDraft, date: string): Promise<StoredMeal | null> {
    const logId = await this.trail.read(userId, 'just-logged');
    const log = logId ? await this.foods.find(userId, logId) : null;
    const isSameMeal =
      log?.confirmed === true &&
      log.loggedOn === date &&
      (!draft.mealStated || log.meal === draft.meal) &&
      sharesFoods(log.items, draft.items);
    return isSameMeal ? log : null;
  }

  async toldBefore(
    userId: string,
    draft: ChatFoodDraft,
    date: string,
    now: Date,
  ): Promise<StoredMeal | null> {
    const recent = await this.justLogged(userId, draft, date);
    if (recent || !draft.mealStated) return recent;
    return this.loggedIn(userId, draft.meal, date, now, (items) => sameFoods(items, draft.items));
  }

  async photoLoggedIn(
    userId: string,
    meal: MealSlot,
    photo: StoredMeal,
    now: Date,
  ): Promise<StoredMeal | null> {
    return this.loggedIn(userId, meal, photo.loggedOn, now, (items) =>
      sharesFoods(items, photo.items),
    );
  }

  async twinOf(
    userId: string,
    previous: StoredMeal,
    corrected: CorrectedMeal,
    now: Date,
  ): Promise<StoredMeal | null> {
    const { logs } = await this.foods.day(userId, previous.loggedOn, now);
    const others = logs.filter((log) => log.confirmed && log.id !== previous.id);
    const twin =
      others.find((log) => log.meal === corrected.meal && sameFoods(log.items, corrected.items)) ??
      (corrected.toldAsRepeated
        ? others.find((log) => sharesFoods(log.items, corrected.items))
        : undefined);
    return twin ? { ...twin, loggedOn: previous.loggedOn } : null;
  }

  async joinOpenQuestion(
    userId: string,
    draft: ChatFoodDraft,
    source: LogSource,
  ): Promise<boolean> {
    for (const { logId } of await this.questions.open(userId)) {
      const asked = await this.foods.find(userId, logId);
      if (!asked || asked.confirmed || !sharesFoods(asked.items, draft.items)) continue;
      const items = asLogItems(draft.items);
      const [told, seen] = source === 'PHOTO' ? [asked.items, items] : [items, asked.items];
      await this.foods.replaceItems(userId, logId, asked.meal, [...told, ...extrasOf(seen, told)]);
      await this.foods.remove(userId, draft.logId);
      return true;
    }
    return false;
  }

  async settleOpenPhotos(userId: string, told: readonly ChatFoodDraft[]): Promise<string[]> {
    const questions: string[] = [];
    for (const { logId } of await this.questions.open(userId)) {
      const photo = await this.foods.find(userId, logId);
      if (!photo || photo.confirmed || photo.source !== 'PHOTO') continue;
      const same = told.find((draft) => sharesFoods(photo.items, draft.items));
      if (!same || !(await this.questions.take(userId, logId))) continue;
      const question = await this.askAboutExtras(
        userId,
        logId,
        same.meal,
        extrasOf(photo.items, same.items),
      );
      if (question) questions.push(question);
    }
    return questions;
  }

  async askAboutExtras(
    userId: string,
    draftId: string,
    meal: MealSlot,
    extras: FoodLogItem[],
  ): Promise<string | null> {
    const totals =
      extras.length > 0 ? await this.foods.replaceItems(userId, draftId, meal, extras) : null;
    if (!totals || totals.energyKcal < EXTRA_WORTH_ASKING_KCAL) {
      await this.foods.remove(userId, draftId);
      return null;
    }
    await this.trail.mark(userId, 'photo-check', draftId);
    return photoExtrasMessage(meal, extras);
  }

  private async loggedIn(
    userId: string,
    meal: MealSlot,
    date: string,
    now: Date,
    matches: (items: readonly FoodLogItem[]) => boolean,
  ): Promise<StoredMeal | null> {
    const { logs } = await this.foods.day(userId, date, now);
    const found = logs.find((log) => log.confirmed && log.meal === meal && matches(log.items));
    return found ? { ...found, loggedOn: date } : null;
  }
}
