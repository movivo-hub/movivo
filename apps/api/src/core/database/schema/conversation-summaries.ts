import { pgTable } from 'drizzle-orm/pg-core';

import { bytea, eventTimestamp, timestampColumns, userIdColumn } from './_shared';
import { users } from './users';

export const conversationSummaries = pgTable('conversation_summaries', {
  userId: userIdColumn()
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  content: bytea('content').notNull(),
  coveredUntil: eventTimestamp('covered_until').notNull(),
  ...timestampColumns,
});
