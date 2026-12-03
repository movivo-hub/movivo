import { date, numeric, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const modelPricing = pgTable(
  'model_pricing',
  {
    id: primaryKeyColumn(),

    model: text('model').notNull(),

    inputPricePer1kCents: numeric('input_price_per_1k_cents', {
      precision: 14,
      scale: 6,
    }).notNull(),
    outputPricePer1kCents: numeric('output_price_per_1k_cents', {
      precision: 14,
      scale: 6,
    }).notNull(),

    currency: text('currency').notNull().default('USD'),

    validFrom: date('valid_from').notNull(),

    validTo: date('valid_to'),

    createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'restrict' }),

    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [unique('uq_model_pricing_model_valid_from').on(table.model, table.validFrom)],
);

export type ModelPricingRow = typeof modelPricing.$inferSelect;
