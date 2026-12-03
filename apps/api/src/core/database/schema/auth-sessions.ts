import { index, pgTable, uniqueIndex } from 'drizzle-orm/pg-core';
import { text, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { staff } from './staff';

export const authSessions = pgTable(
  'auth_sessions',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn()
      .notNull()
      .references(() => staff.id, { onDelete: 'cascade' }),

    refreshTokenHash: text('refresh_token_hash').notNull(),

    jti: uuid('jti').notNull(),

    familyId: uuid('family_id').notNull(),

    expiresAt: eventTimestamp('expires_at').notNull(),

    revokedAt: eventTimestamp('revoked_at'),

    ...timestampColumns,
  },
  (table) => [
    uniqueIndex('uq_auth_sessions_jti').on(table.jti),
    index('idx_auth_sessions_user').on(table.userId, table.createdAt),
    index('idx_auth_sessions_family').on(table.familyId),
    index('idx_auth_sessions_expires_at').on(table.expiresAt),
  ],
);

export type AuthSessionRow = typeof authSessions.$inferSelect;
export type NewAuthSessionRow = typeof authSessions.$inferInsert;
