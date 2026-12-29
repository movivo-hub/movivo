import { and, eq, gte } from 'drizzle-orm';

import { dailyCheckIns } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { collectWeeks } from './review-data';
import { reviewWeekStart } from './review-week';

export async function isQuietWeek(
  tx: TenantTransaction,
  userId: string,
  today: string,
): Promise<boolean> {
  const weekStart = reviewWeekStart(today);
  const [week] = await collectWeeks(tx, userId, weekStart, 1);
  const trained = week && (week.done > 0 || week.ownWorkouts > 0 || week.unfinished > 0);
  const recorded = week && (week.foodLogDays > 0 || week.weightKg !== null);
  if (trained || recorded || week?.checkIn) return false;
  const days = await tx
    .select({ id: dailyCheckIns.id })
    .from(dailyCheckIns)
    .where(and(eq(dailyCheckIns.userId, userId), gte(dailyCheckIns.onDate, weekStart)))
    .limit(1);
  return days.length === 0;
}
