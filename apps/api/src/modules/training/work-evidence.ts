import { and, eq, gte } from 'drizzle-orm';

import { executionMetrics, executionSets } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import type { WorkEvidence } from './workout-log';

export async function readWorkEvidence(
  tx: TenantTransaction,
  executionId: string,
): Promise<WorkEvidence> {
  const sets = await tx
    .select({ id: executionSets.id })
    .from(executionSets)
    .where(
      and(
        eq(executionSets.executionId, executionId),
        eq(executionSets.completed, true),
        gte(executionSets.setNumber, 1),
      ),
    );
  const [row] = await tx
    .select({ metrics: executionMetrics.metrics })
    .from(executionMetrics)
    .where(eq(executionMetrics.executionId, executionId));
  const seconds = row?.metrics.movingSeconds;
  return {
    setsDone: sets.length,
    metrics: row?.metrics ?? null,
    minutes: seconds ? Math.round(seconds / 60) : null,
  };
}
