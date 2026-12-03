import { sql } from 'drizzle-orm';
import type { SubscriptionStatus } from '@movivo/shared';

import { userStatusTransitions } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';

export type LifecycleMarker =
  'TRIAL_STARTED' | 'CONVERTED' | 'RENEWED' | 'PAUSED' | 'RESUMED' | 'CANCELED';

export type TransitionActor = 'SYSTEM' | 'USER' | 'PROFESSIONAL' | 'BACKFILL';

export function lifecycleMarkerFor(
  from: SubscriptionStatus | null,
  to: SubscriptionStatus,
): LifecycleMarker | null {
  if (from === to && to !== 'ACTIVE') return null;
  switch (to) {
    case 'TRIALING':
      return from === null ? 'TRIAL_STARTED' : null;
    case 'CANCELED':
      return 'CANCELED';
    case 'PAUSED':
      return 'PAUSED';
    case 'ACTIVE':
      if (from === 'PAUSED') return 'RESUMED';
      if (from === 'TRIALING') return 'CONVERTED';
      return from === 'ACTIVE' || from === 'PAST_DUE' ? 'RENEWED' : null;
    default:
      return null;
  }
}

export async function recordLifecycleTransition(
  tx: TenantTransaction,
  input: {
    userId: string;
    toStatus: LifecycleMarker;
    actor: TransitionActor;
    reason?: string | null;
    occurredAt?: Date;
  },
): Promise<void> {
  await tx
    .insert(userStatusTransitions)
    .values({
      userId: input.userId,
      fromStatus: sql`(
        select prior.to_status from user_status_transitions prior
        where prior.user_id = ${input.userId}
        order by prior.occurred_at desc, prior.created_at desc limit 1
      )`,
      toStatus: input.toStatus,
      actor: input.actor,
      reason: input.reason ?? null,
      ...(input.occurredAt ? { occurredAt: input.occurredAt } : {}),
    })
    .onConflictDoNothing();
}
