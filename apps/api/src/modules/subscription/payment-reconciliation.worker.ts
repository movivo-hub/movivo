import { Injectable, Optional, type OnModuleInit } from '@nestjs/common';
import { desc, eq, or, type SQL, sql } from 'drizzle-orm';
import { type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { payments, subscriptions } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { QUEUE } from '../jobs/jobs.config';
import { WorkerFactory } from '../jobs/worker.factory';
import { CouponService } from './coupon.service';
import type { GatewayEvent, GatewayName } from './payment/payment-gateway.types';

export const PaymentStatus = {
  SETTLED: 'SETTLED',
  FAILED: 'FAILED',
  REFUNDED: 'REFUNDED',
} as const;
export type PaymentStatus = (typeof PaymentStatus)[keyof typeof PaymentStatus];

export interface PaymentReconciliationJob {
  readonly gateway: GatewayName;
  readonly event: GatewayEvent;
  readonly rawPayload: unknown;
  readonly correlationId: string;
}

export function settlementOf(
  event: GatewayEvent,
): { status: PaymentStatus; amountCents: number } | null {
  const declared = event.amountCents ?? event.priceCents ?? 0;
  const magnitude = Math.abs(declared);
  switch (event.type) {
    case 'CHECKOUT_CONFIRMED':
      return { status: PaymentStatus.SETTLED, amountCents: magnitude };
    case 'PAYMENT_FAILED':
      return { status: PaymentStatus.FAILED, amountCents: 0 };
    case 'REFUNDED':
      return { status: PaymentStatus.REFUNDED, amountCents: -magnitude };
    case 'SUBSCRIPTION_CANCELED':
    case 'AUTHORIZATION_ACTIVE':
      return null;
    default:
      return null;
  }
}

export function financialKeyOf(event: GatewayEvent, status: PaymentStatus): string {
  if (event.externalPaymentId && status !== PaymentStatus.FAILED) {
    return `${status}:${event.externalPaymentId}`;
  }
  return event.eventId;
}

@Injectable()
export class PaymentReconciliationWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly db: TenantDatabase,
    private readonly logger: PinoLogger,
    @Optional() private readonly coupons?: CouponService,
  ) {
    this.logger.setContext(PaymentReconciliationWorker.name);
  }

  onModuleInit(): void {
    this.workers.create<PaymentReconciliationJob>(QUEUE.paymentReconciliation, (job) =>
      this.process(job),
    );
  }

  async process(job: Job<PaymentReconciliationJob>): Promise<void> {
    const { gateway, event, rawPayload, correlationId } = job.data;
    const settlement = settlementOf(event);
    if (!settlement) {
      this.logger.info(
        { event: 'payment_event_not_financial', type: event.type, correlationId },
        'evento do gateway sem movimento financeiro — nada a conciliar',
      );
      return;
    }

    const feeCents = Math.abs(event.feeCents ?? 0);
    const netAmountCents =
      settlement.amountCents >= 0
        ? settlement.amountCents - feeCents
        : settlement.amountCents + feeCents;

    const occurredAt = parseOccurredAt(event.occurredAt);

    const linkedSubscriptionId = await this.db.runAsSystem(async (tx) => {
      const contractMatch = or(
        eq(subscriptions.externalSubscriptionId, event.externalSubscriptionId),
        event.externalPaymentId
          ? eq(subscriptions.externalPaymentId, event.externalPaymentId)
          : undefined,
        event.externalInstallmentId
          ? eq(subscriptions.externalInstallmentId, event.externalInstallmentId)
          : undefined,
        event.externalAuthorizationId
          ? eq(subscriptions.externalAuthorizationId, event.externalAuthorizationId)
          : undefined,
        event.externalCheckoutSessionId
          ? eq(subscriptions.externalCheckoutSessionId, event.externalCheckoutSessionId)
          : undefined,
      ) as SQL;
      const [linked] = await tx
        .select({ id: subscriptions.id, userId: subscriptions.userId })
        .from(subscriptions)
        .where(
          event.userId ? or(contractMatch, eq(subscriptions.userId, event.userId)) : contractMatch,
        )
        .orderBy(sql`(${contractMatch}) desc nulls last`, desc(subscriptions.createdAt))
        .limit(1);

      await tx
        .insert(payments)
        .values({
          subscriptionId: linked?.id ?? null,
          userId: linked?.userId ?? null,
          gateway,
          gatewayEventId: financialKeyOf(event, settlement.status),
          status: settlement.status,
          amountCents: settlement.amountCents,
          netAmountCents,
          occurredAt,
          rawPayload: rawPayload ?? {},
        })
        .onConflictDoNothing({ target: [payments.gateway, payments.gatewayEventId] });

      if (!linked) {
        this.logger.warn(
          { event: 'payment_orphan', gateway, status: settlement.status, correlationId },
          'liquidação sem assinatura correspondente — gravada na fila de exceção',
        );
      }
      return linked?.id ?? null;
    });

    if (linkedSubscriptionId && settlement.status === 'SETTLED' && settlement.amountCents > 0) {
      await this.coupons?.onPaymentSettled(linkedSubscriptionId);
    }
  }
}

function parseOccurredAt(value: string | undefined): Date {
  if (!value) return new Date();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
}
