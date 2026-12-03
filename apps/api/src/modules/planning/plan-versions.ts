import { eq, sql } from 'drizzle-orm';

import { nutritionPlans, trainingPlans } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export type PlanTableKind = 'training' | 'nutrition';

const tableOf = (kind: PlanTableKind) => (kind === 'training' ? trainingPlans : nutritionPlans);

export async function nextPlanVersion(
  tx: TenantTransaction,
  userId: string,
  kind: PlanTableKind,
): Promise<number> {
  const table = tableOf(kind);
  const [row] = await tx
    .select({ max: sql<number | null>`max(${table.version})` })
    .from(table)
    .where(eq(table.userId, userId));
  return Number(row?.max ?? 0) + 1;
}

export async function nextDeliveredVersion(
  tx: TenantTransaction,
  userId: string,
  kind: PlanTableKind,
): Promise<number> {
  const table = tableOf(kind);
  const [row] = await tx
    .select({ max: sql<number | null>`max(${table.deliveredVersion})` })
    .from(table)
    .where(eq(table.userId, userId));
  return Number(row?.max ?? 0) + 1;
}
