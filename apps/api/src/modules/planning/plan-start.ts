import { and, eq, gte, inArray, lte } from 'drizzle-orm';

import { planSessions, scheduledSessions, trainingPlans } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import type { StudentNow } from '../../core/time/student-clock';
import { occurrencesOf } from './calc/plan-check';
import { addDays, type WeekOccurrence } from './calc/week-planner';

const LAST_HOUR_TO_START_TODAY = 15;

export function planStartOn({ data, hora }: StudentNow, replacesActive: boolean): string {
  const late = Number(hora.slice(0, 2)) >= LAST_HOUR_TO_START_TODAY;
  return replacesActive || late ? addDays(data, 1) : data;
}

export async function trainedAround(
  tx: TenantTransaction,
  userId: string,
  { weekStart, today, from }: { weekStart: string; today: string; from: string },
): Promise<WeekOccurrence[]> {
  const rows = await tx
    .select({
      on: scheduledSessions.scheduledOn,
      status: scheduledSessions.status,
      key: planSessions.key,
      structure: trainingPlans.structure,
    })
    .from(scheduledSessions)
    .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
    .innerJoin(trainingPlans, eq(trainingPlans.id, scheduledSessions.planId))
    .where(
      and(
        eq(scheduledSessions.userId, userId),
        gte(scheduledSessions.scheduledOn, addDays(weekStart, -1)),
        lte(scheduledSessions.scheduledOn, addDays(weekStart, 6)),
        inArray(scheduledSessions.status, ['DONE', 'PARTIAL', 'PLANNED']),
      ),
    );
  return rows.flatMap(({ on, status, key, structure }) => {
    const stillToday = status === 'PLANNED' && on >= today && on < from;
    const session = structure.sessions.find((s) => s.key === key);
    if (!session || (status === 'PLANNED' && !stillToday)) return [];
    return occurrencesOf([{ ...session, weeklyFrequency: 1 }], {}, weekStart).map((occurrence) => ({
      ...occurrence,
      fixedOn: on,
      done: true,
    }));
  });
}
