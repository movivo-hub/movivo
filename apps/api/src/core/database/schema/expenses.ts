import {
  boolean,
  date,
  index,
  integer,
  pgEnum,
  pgTable,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core';

import { ExpenseCategory, ExpenseRecurrencePeriod } from '@movivo/shared';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const expenseCategoryEnum = pgEnum(
  'expense_category',
  Object.values(ExpenseCategory) as [string, ...string[]],
);

export const expenseRecurrencePeriodEnum = pgEnum(
  'expense_recurrence_period',
  Object.values(ExpenseRecurrencePeriod) as [string, ...string[]],
);

export const expenses = pgTable(
  'expenses',
  {
    id: primaryKeyColumn(),

    occurredOn: date('occurred_on').notNull(),

    amountCents: integer('amount_cents').notNull(),

    currency: text('currency').notNull().default('BRL'),

    category: expenseCategoryEnum('category').notNull(),

    supplier: text('supplier').notNull(),

    description: text('description').notNull(),

    isRecurring: boolean('is_recurring').notNull().default(false),

    recurrencePeriod: expenseRecurrencePeriodEnum('recurrence_period'),

    receiptRef: text('receipt_ref'),

    reversesExpenseId: uuid('reverses_expense_id'),

    recurringParentId: uuid('recurring_parent_id'),

    createdBy: uuid('created_by')
      .notNull()
      .references(() => staff.id, { onDelete: 'restrict' }),

    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_expenses_recurring_period').on(table.recurringParentId, table.occurredOn),
    unique('uq_expenses_reversal').on(table.reversesExpenseId),
    index('idx_expenses_occurred_on').on(table.occurredOn),
  ],
);

export type ExpenseRow = typeof expenses.$inferSelect;
export type NewExpenseRow = typeof expenses.$inferInsert;
