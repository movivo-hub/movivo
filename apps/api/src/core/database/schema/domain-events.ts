import { sql } from 'drizzle-orm';
import { index, jsonb, pgTable, primaryKey, smallint, uuid, varchar } from 'drizzle-orm/pg-core';

import { domainEventTypeSchema, type DomainEventPayload } from '@movivo/shared';

import { checkOneOf, eventTimestamp, primaryKeyColumn } from './_shared';
import { users } from './users';

export const domainEvents = pgTable(
  'domain_events',
  {
    id: primaryKeyColumn(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'cascade' }),
    type: varchar('type', { length: 40 }).notNull(),
    payload: jsonb('payload').$type<DomainEventPayload>().notNull(),
    occurredAt: eventTimestamp('occurred_at').notNull().defaultNow(),
    publishedAt: eventTimestamp('published_at'),
    attempts: smallint('attempts').notNull().default(0),
  },
  (t) => [
    index('idx_domain_events_unpublished')
      .on(t.occurredAt)
      .where(sql`${t.publishedAt} is null`),
    index('idx_domain_events_user').on(t.userId, t.occurredAt),
    checkOneOf('ck_domain_events_type', t.type, domainEventTypeSchema.options),
  ],
);

export const domainEventReceipts = pgTable(
  'domain_event_receipts',
  {
    eventId: uuid('event_id')
      .notNull()
      .references(() => domainEvents.id, { onDelete: 'cascade' }),
    consumer: varchar('consumer', { length: 60 }).notNull(),
    status: varchar('status', { length: 12 }).notNull().default('PROCESSING'),
    claimedAt: eventTimestamp('claimed_at').notNull().defaultNow(),
    processedAt: eventTimestamp('processed_at'),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.consumer] }),
    checkOneOf('ck_domain_event_receipts_status', t.status, ['PROCESSING', 'DONE']),
  ],
);
