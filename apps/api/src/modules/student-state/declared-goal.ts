import { and, desc, eq } from 'drizzle-orm';

import type { DeclaredGoal, DeclaredGoalKind } from '@movivo/shared';

import { studentGoals } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

const EVENT_GOALS: ReadonlySet<DeclaredGoalKind> = new Set([
  'RACE_PREPARATION',
  'HYROX_PREPARATION',
]);
const MAX_SECONDARY_GOALS = 3;

export function goalWithPrimary(declared: DeclaredGoal, primary: DeclaredGoalKind): DeclaredGoal {
  const eventStands = declared.targetEvent !== undefined && EVENT_GOALS.has(declared.primary);
  const secondary = eventStands ? [declared.primary, ...declared.secondary] : declared.secondary;
  return {
    ...declared,
    primary,
    secondary: secondary.filter((goal) => goal !== primary).slice(0, MAX_SECONDARY_GOALS),
  };
}

export async function replaceDeclaredGoal(
  tx: TenantTransaction,
  userId: string,
  change: (declared: DeclaredGoal) => DeclaredGoal | null,
  today: string,
): Promise<boolean> {
  const [goal] = await tx
    .select({ id: studentGoals.id, version: studentGoals.version, declared: studentGoals.declared })
    .from(studentGoals)
    .where(and(eq(studentGoals.userId, userId), eq(studentGoals.status, 'ACTIVE')))
    .orderBy(desc(studentGoals.version))
    .limit(1);
  const declared = goal ? change(goal.declared) : null;
  if (!goal || !declared) return false;
  const [latest] = await tx
    .select({ version: studentGoals.version })
    .from(studentGoals)
    .where(eq(studentGoals.userId, userId))
    .orderBy(desc(studentGoals.version))
    .limit(1);
  await tx.update(studentGoals).set({ status: 'SUPERSEDED' }).where(eq(studentGoals.id, goal.id));
  await tx.insert(studentGoals).values({
    userId,
    version: (latest?.version ?? goal.version) + 1,
    declared,
    startedOn: today,
  });
  return true;
}

export function changePrimaryGoal(
  tx: TenantTransaction,
  userId: string,
  primary: DeclaredGoalKind,
  today: string,
): Promise<boolean> {
  return replaceDeclaredGoal(
    tx,
    userId,
    (declared) => (declared.primary === primary ? null : goalWithPrimary(declared, primary)),
    today,
  );
}
