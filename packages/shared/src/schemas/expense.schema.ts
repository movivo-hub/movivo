import { z } from 'zod';

import { ExpenseCategory, ExpenseRecurrencePeriod } from '../enums/expense';

const isoDate = z.iso.date({ error: 'Data deve ser válida e estar em `YYYY-MM-DD`.' });

export const expenseCategorySchema = z.enum(
  Object.values(ExpenseCategory) as [ExpenseCategory, ...ExpenseCategory[]],
);
export const expenseRecurrencePeriodSchema = z.enum(
  Object.values(ExpenseRecurrencePeriod) as [ExpenseRecurrencePeriod, ...ExpenseRecurrencePeriod[]],
);

export const createExpenseSchema = z
  .object({
    occurredOn: isoDate,
    amountCents: z.number().int().positive().max(1_000_000_000),
    currency: z.literal('BRL').default('BRL'),
    category: expenseCategorySchema,
    supplier: z.string().trim().min(1).max(160),
    description: z.string().trim().min(1).max(500),
    isRecurring: z.boolean().default(false),
    recurrencePeriod: expenseRecurrencePeriodSchema.nullish(),
    receiptRef: z.string().trim().max(500).nullish(),
  })
  .refine((input) => !input.isRecurring || Boolean(input.recurrencePeriod), {
    message: 'Despesa recorrente exige `recurrencePeriod`.',
    path: ['recurrencePeriod'],
  });
export type CreateExpenseInput = z.input<typeof createExpenseSchema>;

export const reverseExpenseSchema = z.object({
  reason: z.string().trim().min(3).max(500),
});

export const createModelPricingSchema = z.object({
  model: z.string().trim().min(1).max(120),
  inputPricePer1kCents: z.number().nonnegative().max(1_000_000),
  outputPricePer1kCents: z.number().nonnegative().max(1_000_000),
  currency: z.enum(['USD', 'BRL']).default('USD'),
  validFrom: isoDate,
});
export type CreateModelPricingInput = z.input<typeof createModelPricingSchema>;
