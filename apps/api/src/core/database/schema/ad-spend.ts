import { date, index, integer, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const adSpend = pgTable(
  'ad_spend',
  {
    id: primaryKeyColumn(),

    channel: text('channel').notNull(),

    campaign: text('campaign').notNull(),

    spentOn: date('spent_on').notNull(),

    amountCents: integer('amount_cents').notNull(),

    reversesAdSpendId: uuid('reverses_ad_spend_id'),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => staff.id, { onDelete: 'restrict' }),

    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_ad_spend_reversal').on(table.reversesAdSpendId),
    index('idx_ad_spend_spent_on').on(table.spentOn),
    index('idx_ad_spend_channel').on(table.channel, table.spentOn),
  ],
);

export type AdSpendRow = typeof adSpend.$inferSelect;
export type NewAdSpendRow = typeof adSpend.$inferInsert;
