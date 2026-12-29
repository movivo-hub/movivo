import { and, eq, gte, inArray, lte } from 'drizzle-orm';

import { scheduledSessions, sessionExecutions } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

const TRAINING_DAY_STATUSES = ['PLANNED', 'DONE', 'PARTIAL', 'MISSED'];

export async function trainingDatesOf(
  tx: TenantTransaction,
  userId: string,
  from: string,
  to: string = from,
): Promise<Set<string>> {
  const scheduled = await tx
    .selectDistinct({ date: scheduledSessions.scheduledOn })
    .from(scheduledSessions)
    .where(
      and(
        eq(scheduledSessions.userId, userId),
        gte(scheduledSessions.scheduledOn, from),
        lte(scheduledSessions.scheduledOn, to),
        inArray(scheduledSessions.status, TRAINING_DAY_STATUSES),
      ),
    );
  const executed = await tx
    .selectDistinct({ date: sessionExecutions.performedOn })
    .from(sessionExecutions)
    .where(
      and(
        eq(sessionExecutions.userId, userId),
        gte(sessionExecutions.performedOn, from),
        lte(sessionExecutions.performedOn, to),
      ),
    );
  return new Set([...scheduled, ...executed].map((row) => row.date));
}
