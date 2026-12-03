import { index, pgTable, smallint, varchar } from 'drizzle-orm/pg-core';

import {
  bytea,
  checkOneOf,
  eventTimestamp,
  primaryKeyColumn,
  timestampColumns,
  userIdColumn,
} from './_shared';
import { users } from './users';

export const MEMORY_KINDS = [
  'ROUTINE',
  'MOTIVATION',
  'BARRIER',
  'PREFERENCE',
  'PERSONAL',
  'HEALTH_CONTEXT',
  'COMMUNICATION',
  'MILESTONE',
] as const;
export type MemoryKind = (typeof MEMORY_KINDS)[number];

export const MEMORY_ORIGINS = [
  'CONVERSATION',
  'WORKOUT',
  'CHECK_IN',
  'REASSESSMENT',
  'AGENT',
] as const;
export type MemoryOrigin = (typeof MEMORY_ORIGINS)[number];

export const studentMemories = pgTable(
  'student_memories',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    kind: varchar('kind', { length: 16 }).notNull(),
    content: bytea('content').notNull(),
    importance: smallint('importance').notNull().default(2),
    origin: varchar('origin', { length: 16 }).notNull(),
    recordedAt: eventTimestamp('recorded_at').notNull().defaultNow(),
    lastUsedAt: eventTimestamp('last_used_at'),
    retiredAt: eventTimestamp('retired_at'),
    ...timestampColumns,
  },
  (t) => [
    index('idx_student_memories_user').on(t.userId, t.retiredAt),
    checkOneOf('ck_student_memories_kind', t.kind, MEMORY_KINDS),
    checkOneOf('ck_student_memories_origin', t.origin, MEMORY_ORIGINS),
  ],
);
