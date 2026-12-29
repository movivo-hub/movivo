import { z } from 'zod';

import { declaredGoalKindSchema, type CycleReassessmentAnswers } from '@movivo/shared';

import { foodOperationSchema, type FoodOperation } from '../conversation/record-update-task';
import { foodWrittenIn } from '../planning/food-change';
import { fold } from '../planning/tasks/common';

export const studentChangesSchema = z.object({
  goal: declaredGoalKindSchema.nullable(),
  food: z.array(foodOperationSchema).max(6),
});
export type StudentChanges = z.infer<typeof studentChangesSchema>;

export const NO_STUDENT_CHANGES: StudentChanges = { goal: null, food: [] };

type Restriction = Extract<FoodOperation, { type: 'DIETARY_RESTRICTION' }>['restriction'];

const RESTRICTION_WORDS: Record<Restriction, RegExp> = {
  VEGETARIAN: /vegetarian/,
  VEGAN: /vegan/,
  LACTOSE_FREE: /lactose|laticin|\bleite/,
  GLUTEN_FREE: /gluten|celiac/,
  HALAL: /halal/,
  KOSHER: /kosher|casher/,
  OTHER: /./,
};

function writtenBy(answers: CycleReassessmentAnswers): string[] {
  const { nutrition, health, whatDidNot, freeText } = answers;
  return [
    nutrition.newRestrictions,
    nutrition.difficulties,
    health.notes,
    whatDidNot,
    freeText,
  ].filter(Boolean);
}

function isWritten(operation: FoodOperation, texts: readonly string[]): boolean {
  switch (operation.type) {
    case 'DIETARY_RESTRICTION':
      return RESTRICTION_WORDS[operation.restriction].test(fold(texts.join(' ')));
    case 'FOOD_ALLERGY':
      return foodWrittenIn(operation.allergen, texts);
    case 'FOOD_PREFERENCE':
      return foodWrittenIn(operation.food, texts);
  }
}

export function changesWritten(
  answers: CycleReassessmentAnswers | null,
  { goal, food }: StudentChanges,
): StudentChanges {
  if (!answers) return NO_STUDENT_CHANGES;
  const texts = writtenBy(answers);
  return {
    goal: answers.goals.stillTheSame ? null : goal,
    food: food.filter((operation) => isWritten(operation, texts)),
  };
}
