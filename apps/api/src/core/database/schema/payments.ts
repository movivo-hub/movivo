import { index, integer, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, userIdColumn } from './_shared';
import { subscriptions } from './subscriptions';
import { users } from './users';

export const payments = pgTable(
  'payments',
  {
    id: primaryKeyColumn(),

    subscriptionId: uuid('subscription_id').references(() => subscriptions.id, {
      onDelete: 'restrict',
    }),

    userId: userIdColumn().references(() => users.id, { onDelete: 'restrict' }),

    gateway: text('gateway').notNull(),

    gatewayEventId: text('gateway_event_id').notNull(),

    status: text('status').notNull(),

    amountCents: integer('amount_cents').notNull(),

    netAmountCents: integer('net_amount_cents').notNull(),

    occurredAt: eventTimestamp('occurred_at').notNull(),

    rawPayload: jsonb('raw_payload').notNull(),

    receivedAt: eventTimestamp('received_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_payments_gateway_event').on(table.gateway, table.gatewayEventId),
    index('idx_payments_occurred_at').on(table.occurredAt),
    index('idx_payments_subscription').on(table.subscriptionId, table.occurredAt),
  ],
);

export type PaymentRow = typeof payments.$inferSelect;
export type NewPaymentRow = typeof payments.$inferInsert;
