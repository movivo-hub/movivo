import { and, eq } from 'drizzle-orm';

import { nutritionPlans, trainingPlans } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { lastDayOfCycle, nutritionLastDay } from './cycle-end';

export interface CurrentCycle {
  trainingPlanId: string | null;
  nutritionPlanId: string | null;
  lastDay: string;
}

export async function currentCycleOf(
  tx: TenantTransaction,
  userId: string,
): Promise<CurrentCycle | null> {
  const [training] = await tx
    .select({
      id: trainingPlans.id,
      startsOn: trainingPlans.startsOn,
      structure: trainingPlans.structure,
    })
    .from(trainingPlans)
    .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
  const [nutrition] = await tx
    .select({ id: nutritionPlans.id, startsOn: nutritionPlans.startsOn })
    .from(nutritionPlans)
    .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
  if (training) {
    return {
      trainingPlanId: training.id,
      nutritionPlanId: nutrition?.id ?? null,
      lastDay: lastDayOfCycle(
        training.startsOn,
        training.structure.phases.map((phase) => phase.weeks),
      ),
    };
  }
  return nutrition
    ? {
        trainingPlanId: null,
        nutritionPlanId: nutrition.id,
        lastDay: nutritionLastDay(nutrition.startsOn),
      }
    : null;
}
