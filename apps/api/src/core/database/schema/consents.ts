import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  index,
  inet,
  pgTable,
  smallint,
  text,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { anamnesisSessions } from './anamnesis-sessions';
import { consentTypeEnum } from './enums';
import { users } from './users';

export const consents = pgTable(
  'consents',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn().references(() => users.id, { onDelete: 'restrict' }),

    anamnesisSessionId: uuid('anamnesis_session_id').references(() => anamnesisSessions.id, {
      onDelete: 'cascade',
    }),

    consentType: consentTypeEnum('consent_type').notNull(),

    version: varchar('version', { length: 40 }).notNull(),

    cycle: smallint('cycle').notNull().default(1),

    accepted: boolean('accepted').notNull(),

    ipAddress: inet('ip_address'),

    userAgent: text('user_agent'),

    acceptedAt: eventTimestamp('accepted_at').notNull().defaultNow(),

    revokedAt: eventTimestamp('revoked_at'),

    ...timestampColumns,
  },
  (table) => [
    unique('uq_consents_user_type_version_cycle').on(
      table.userId,
      table.consentType,
      table.version,
      table.cycle,
    ),
    unique('uq_consents_session_type_version').on(
      table.anamnesisSessionId,
      table.consentType,
      table.version,
    ),
    check(
      'ck_consents_subject',
      sql`${table.userId} IS NOT NULL OR ${table.anamnesisSessionId} IS NOT NULL`,
    ),
    index('idx_consents_user').on(table.userId, table.acceptedAt),
    index('idx_consents_session').on(table.anamnesisSessionId),
  ],
);

export type ConsentRow = typeof consents.$inferSelect;
export type NewConsentRow = typeof consents.$inferInsert;
