import { sql } from 'drizzle-orm';
import { check, index, jsonb, pgTable, text, uuid, varchar } from 'drizzle-orm/pg-core';

import {
  checkOneOf,
  eventTimestamp,
  primaryKeyColumn,
  timestampColumns,
  userIdColumn,
} from './_shared';
import { nutritionPlans } from './nutrition';
import { trainingPlans } from './training';
import { users } from './users';

export const PROTOCOL_GUIDANCE_STATUSES = ['PENDING', 'SENT', 'SUPERSEDED'] as const;

export const protocolGuidances = pgTable(
  'protocol_guidances',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    trainingPlanId: uuid('training_plan_id').references(() => trainingPlans.id, {
      onDelete: 'cascade',
    }),
    nutritionPlanId: uuid('nutrition_plan_id').references(() => nutritionPlans.id, {
      onDelete: 'cascade',
    }),
    concerns: jsonb('concerns').$type<string[]>().notNull().default([]),
    message: text('message').notNull(),
    sourceIds: jsonb('source_ids').$type<string[]>().notNull().default([]),
    status: varchar('status', { length: 16 }).notNull().default('PENDING'),
    sentAt: eventTimestamp('sent_at'),
    createdAt: timestampColumns.createdAt,
  },
  (t) => [
    index('idx_protocol_guidances_user_status').on(t.userId, t.status),
    checkOneOf('ck_protocol_guidances_status', t.status, PROTOCOL_GUIDANCE_STATUSES),
    check(
      'ck_protocol_guidances_message_length',
      sql`char_length(${t.message}) BETWEEN 1 AND 2000`,
    ),
    check(
      'ck_protocol_guidances_plan',
      sql`${t.trainingPlanId} IS NOT NULL OR ${t.nutritionPlanId} IS NOT NULL`,
    ),
  ],
);
