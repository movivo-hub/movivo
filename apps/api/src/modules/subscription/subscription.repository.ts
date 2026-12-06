import { Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, isNull, lte, or, type SQL } from 'drizzle-orm';

import type { BiologicalSex, CancellationFeedback } from '@movivo/shared';

import {
  subscriptionCancellationFeedbacks,
  subscriptions,
  users,
  type NewSubscriptionRow,
  type SubscriptionRow,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import {
  lifecycleMarkerFor,
  recordLifecycleTransition,
  type TransitionActor,
} from './subscription-lifecycle';
import type { GatewayEvent } from './payment/payment-gateway.types';
import { canTransition, InvalidTransitionError } from './subscription-model';

@Injectable()
export class SubscriptionRepository {
  constructor(private readonly db: TenantDatabase) {}

  async findByUserId(userId: string): Promise<SubscriptionRow | null> {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select()
        .from(subscriptions)
        .where(eq(subscriptions.userId, userId))
        .orderBy(desc(subscriptions.createdAt))
        .limit(1),
    );
    return row ?? null;
  }

  async findForGatewayEvent(event: GatewayEvent): Promise<SubscriptionRow | null> {
    const predicates: SQL[] = [];
    if (event.externalSubscriptionId) {
      predicates.push(eq(subscriptions.externalSubscriptionId, event.externalSubscriptionId));
    }
    if (event.externalPaymentId) {
      predicates.push(eq(subscriptions.externalPaymentId, event.externalPaymentId));
    }
    if (event.externalInstallmentId) {
      predicates.push(eq(subscriptions.externalInstallmentId, event.externalInstallmentId));
    }
    if (event.externalAuthorizationId) {
      predicates.push(eq(subscriptions.externalAuthorizationId, event.externalAuthorizationId));
    }
    if (event.externalCheckoutSessionId) {
      predicates.push(eq(subscriptions.externalCheckoutSessionId, event.externalCheckoutSessionId));
    }
    const byContract = predicates.length ? await this.select(or(...predicates) as SQL) : null;
    if (byContract || !event.externalCustomerId) return byContract;
    return this.select(eq(subscriptions.externalCustomerId, event.externalCustomerId));
  }

  private async select(where: SQL): Promise<SubscriptionRow | null> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.select().from(subscriptions).where(where).orderBy(desc(subscriptions.createdAt)).limit(1),
    );
    return row ?? null;
  }

  async findActiveWithEndedPeriod(now: Date, limit: number): Promise<string[]> {
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({ userId: subscriptions.userId })
        .from(subscriptions)
        .where(and(eq(subscriptions.status, 'ACTIVE'), lte(subscriptions.currentPeriodEnd, now)))
        .orderBy(asc(subscriptions.currentPeriodEnd))
        .limit(limit),
    );
    return rows.map((row) => row.userId);
  }

  async findFirstName(userId: string): Promise<string | null> {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1),
    );
    return row?.name?.trim().split(/\s+/)[0] || null;
  }

  async findBiologicalSex(userId: string): Promise<BiologicalSex | null> {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ biologicalSex: users.biologicalSex })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    );
    return row?.biologicalSex ?? null;
  }

  async findSubscriberByPhone(phoneE164: string): Promise<string | null> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .innerJoin(subscriptions, eq(subscriptions.userId, users.id))
        .where(and(eq(users.phoneNumber, phoneE164), isNull(users.anonymizedAt)))
        .limit(1),
    );
    return row?.id ?? null;
  }

  async insert(values: NewSubscriptionRow): Promise<SubscriptionRow> {
    const row = await this.db.runAsUser(values.userId, 'USER', async (tx) => {
      const [inserted] = await tx
        .insert(subscriptions)
        .values(values)
        .onConflictDoNothing({ target: subscriptions.userId })
        .returning();
      if (!inserted) {
        const [existing] = await tx
          .select()
          .from(subscriptions)
          .where(eq(subscriptions.userId, values.userId))
          .limit(1);
        return existing ?? null;
      }
      const marker = lifecycleMarkerFor(null, inserted.status);
      if (marker) {
        await recordLifecycleTransition(tx, {
          userId: values.userId,
          toStatus: marker,
          actor: 'SYSTEM',
        });
      }
      return inserted;
    });
    if (!row) throw new Error('subscription insert não retornou linha');
    return row;
  }

  async patch(
    userId: string,
    id: string,
    values: Partial<NewSubscriptionRow>,
    transition: { actor: TransitionActor; reason?: string | null } = { actor: 'SYSTEM' },
  ): Promise<void> {
    await this.db.runAsUser(userId, 'USER', async (tx) => {
      if (!values.status) {
        await tx.update(subscriptions).set(values).where(eq(subscriptions.id, id));
        return;
      }
      const [before] = await tx
        .select({ status: subscriptions.status })
        .from(subscriptions)
        .where(eq(subscriptions.id, id))
        .for('update');
      if (!before) throw new NotFoundException('Assinatura não encontrada.');
      if (!canTransition(before.status, values.status)) {
        throw new InvalidTransitionError(before.status, values.status);
      }
      await tx.update(subscriptions).set(values).where(eq(subscriptions.id, id));
      const marker = lifecycleMarkerFor(before.status, values.status);
      if (marker) {
        await recordLifecycleTransition(tx, {
          userId,
          toStatus: marker,
          actor: transition.actor,
          reason: transition.reason ?? null,
        });
      }
    });
  }

  async recordCancellationFeedback(
    userId: string,
    subscriptionId: string,
    feedback: CancellationFeedback,
  ): Promise<void> {
    await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.insert(subscriptionCancellationFeedbacks).values({
        userId,
        subscriptionId,
        reason: feedback.reason,
        details: feedback.details,
        contactOk: feedback.contactOk,
      }),
    );
  }
}
