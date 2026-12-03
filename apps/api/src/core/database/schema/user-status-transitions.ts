import { pgTable, text, unique, index } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { statusTransitionActorEnum, userLifecycleStatusEnum } from './enums';
import { users } from './users';

export const userStatusTransitions = pgTable(
  'user_status_transitions',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    fromStatus: userLifecycleStatusEnum('from_status'),

    toStatus: userLifecycleStatusEnum('to_status').notNull(),

    occurredAt: eventTimestamp('occurred_at').notNull().defaultNow(),

    reason: text('reason'),

    actor: statusTransitionActorEnum('actor').notNull().default('SYSTEM'),

    ...timestampColumns,
  },
  (table) => [
    unique('uq_user_status_transitions_event').on(table.userId, table.toStatus, table.occurredAt),
    index('idx_user_status_transitions_to_status').on(table.toStatus, table.occurredAt),
    index('idx_user_status_transitions_user').on(table.userId, table.occurredAt),
  ],
);

export type UserStatusTransitionRow = typeof userStatusTransitions.$inferSelect;
export type NewUserStatusTransitionRow = typeof userStatusTransitions.$inferInsert;
