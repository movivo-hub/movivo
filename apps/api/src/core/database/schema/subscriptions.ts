import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  integer,
  pgTable,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { paymentProviderEnum, subscriptionPlanEnum, subscriptionStatusEnum } from './enums';
import { users } from './users';

export const subscriptions = pgTable(
  'subscriptions',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    plan: subscriptionPlanEnum('plan').notNull(),

    priceCents: integer('price_cents').notNull(),

    monthlyPriceCents: integer('monthly_price_cents').notNull(),
    totalPriceCents: integer('total_price_cents').notNull(),
    commitmentMonths: integer('commitment_months').notNull(),

    currency: varchar('currency', { length: 3 }).notNull().default('BRL'),

    status: subscriptionStatusEnum('status').notNull().default('TRIALING'),

    paymentProvider: paymentProviderEnum('payment_provider'),

    externalSubscriptionId: varchar('external_subscription_id', { length: 255 }),
    externalCustomerId: varchar('external_customer_id', { length: 255 }),
    externalCheckoutSessionId: varchar('external_checkout_session_id', { length: 255 }),
    checkoutUrl: varchar('checkout_url', { length: 500 }),
    externalPriceId: varchar('external_price_id', { length: 255 }),
    externalPaymentId: varchar('external_payment_id', { length: 255 }),
    externalInstallmentId: varchar('external_installment_id', { length: 255 }),
    externalAuthorizationId: varchar('external_authorization_id', { length: 255 }),

    paymentMethod: varchar('payment_method', { length: 30 }),
    installmentCount: integer('installment_count'),
    authorizedPaymentCount: integer('authorized_payment_count'),
    paymentAttempt: integer('payment_attempt').notNull().default(0),

    activatedAt: eventTimestamp('activated_at'),

    trialStartedAt: eventTimestamp('trial_started_at'),
    trialEndsAt: eventTimestamp('trial_ends_at'),
    currentPeriodStart: eventTimestamp('current_period_start'),
    currentPeriodEnd: eventTimestamp('current_period_end'),
    nextBillingAt: eventTimestamp('next_billing_at'),
    canceledAt: eventTimestamp('canceled_at'),

    cancelReason: text('cancel_reason'),

    termsVersion: varchar('terms_version', { length: 30 }),
    termsAcceptedAt: eventTimestamp('terms_accepted_at'),

    ...timestampColumns,
  },
  (table) => [
    uniqueIndex('uq_subscriptions_user').on(table.userId),
    index('idx_subscriptions_status').on(table.status),
    index('idx_subscriptions_trial_ends_at').on(table.trialEndsAt),
    uniqueIndex('uq_subscriptions_external_id').on(table.externalSubscriptionId),
    uniqueIndex('uq_subscriptions_external_checkout_session').on(table.externalCheckoutSessionId),
    uniqueIndex('uq_subscriptions_external_payment').on(table.externalPaymentId),
    uniqueIndex('uq_subscriptions_external_installment').on(table.externalInstallmentId),
    uniqueIndex('uq_subscriptions_external_authorization').on(table.externalAuthorizationId),
    check('ck_subscriptions_monthly_price_positive', sql`${table.monthlyPriceCents} > 0`),
    check('ck_subscriptions_total_price_positive', sql`${table.totalPriceCents} > 0`),
    check('ck_subscriptions_commitment_months', sql`${table.commitmentMonths} between 1 and 12`),
    check(
      'ck_subscriptions_payment_method',
      sql`${table.paymentMethod} in ('CARD', 'PIX', 'PIX_AUTOMATIC')`,
    ),
    check('ck_subscriptions_installment_count', sql`${table.installmentCount} between 1 and 12`),
    check(
      'ck_subscriptions_authorized_payment_count',
      sql`${table.authorizedPaymentCount} between 1 and 12`,
    ),
    check('ck_subscriptions_payment_attempt', sql`${table.paymentAttempt} >= 0`),
  ],
);

export type SubscriptionRow = typeof subscriptions.$inferSelect;
export type NewSubscriptionRow = typeof subscriptions.$inferInsert;

export const subscriptionCancellationFeedbacks = pgTable(
  'subscription_cancellation_feedbacks',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    subscriptionId: uuid('subscription_id')
      .notNull()
      .references(() => subscriptions.id, { onDelete: 'cascade' }),
    reason: varchar('reason', { length: 24 }).notNull(),
    details: text('details').notNull().default(''),
    contactOk: boolean('contact_ok').notNull().default(false),
    createdAt: timestampColumns.createdAt,
  },
  (table) => [
    index('idx_cancellation_feedbacks_created_at').on(table.createdAt),
    index('idx_cancellation_feedbacks_user').on(table.userId),
    check(
      'ck_cancellation_feedbacks_reason',
      sql`${table.reason} in ('PRICE', 'NO_TIME', 'NO_RESULTS', 'HARD_TO_FOLLOW', 'INJURY', 'PREFERS_IN_PERSON', 'TAKING_A_BREAK', 'OTHER')`,
    ),
    check('ck_cancellation_feedbacks_details_length', sql`char_length(${table.details}) <= 500`),
  ],
);

export type CancellationFeedbackRow = typeof subscriptionCancellationFeedbacks.$inferSelect;
