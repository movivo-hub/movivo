import { and, eq, gte } from 'drizzle-orm';

import { checkIns, cycleReassessments } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export interface OpenForms {
  reassessment: boolean;
  checkIn: boolean;
}

export async function openFormsOf(
  tx: TenantTransaction,
  userId: string,
  now: Date,
): Promise<OpenForms> {
  const [reassessment] = await tx
    .select({ id: cycleReassessments.id })
    .from(cycleReassessments)
    .where(and(eq(cycleReassessments.userId, userId), eq(cycleReassessments.status, 'SENT')))
    .limit(1);
  const [checkIn] = await tx
    .select({ id: checkIns.id })
    .from(checkIns)
    .where(
      and(eq(checkIns.userId, userId), eq(checkIns.status, 'SENT'), gte(checkIns.expiresAt, now)),
    )
    .limit(1);
  return { reassessment: reassessment !== undefined, checkIn: checkIn !== undefined };
}
