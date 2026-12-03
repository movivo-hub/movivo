import { boolean, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp } from './_shared';
import { staff } from './staff';

export const systemSecrets = pgTable('system_secrets', {
  key: text('key').primaryKey(),
  valueCipher: text('value_cipher').notNull(),
  lastTestOk: boolean('last_test_ok'),
  lastTestMessage: text('last_test_message'),
  lastTestAt: eventTimestamp('last_test_at'),
  updatedBy: uuid('updated_by').references(() => staff.id, { onDelete: 'set null' }),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
});

export const systemSecretTests = pgTable('system_secret_tests', {
  key: text('key').primaryKey(),
  ok: boolean('ok').notNull(),
  message: text('message').notNull(),
  testedAt: eventTimestamp('tested_at').notNull().defaultNow(),
});
