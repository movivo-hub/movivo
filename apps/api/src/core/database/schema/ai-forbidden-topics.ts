import { sql } from 'drizzle-orm';
import { check, jsonb, integer, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { ForbiddenTopicStatus } from '@movivo/shared';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const aiForbiddenTopicStatusEnum = pgEnum('ai_forbidden_topic_status', [
  ForbiddenTopicStatus.DRAFT,
  ForbiddenTopicStatus.PENDING_APPROVAL,
  ForbiddenTopicStatus.APPROVED,
  ForbiddenTopicStatus.RETIRED,
]);

export const aiForbiddenTopicActionEnum = pgEnum('ai_forbidden_topic_action', ['BLOCK']);

export const aiForbiddenTopics = pgTable(
  'ai_forbidden_topics',
  {
    id: primaryKeyColumn(),
    topicKey: text('topic_key').notNull(),
    label: text('label').notNull(),
    phrases: jsonb('phrases').$type<string[]>().notNull(),
    action: aiForbiddenTopicActionEnum('action').notNull().default('BLOCK'),
    version: integer('version').notNull(),
    status: aiForbiddenTopicStatusEnum('status').notNull().default('DRAFT'),
    changeNote: text('change_note').notNull(),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => staff.id, { onDelete: 'restrict' }),
    approvedBy: uuid('approved_by').references(() => staff.id, { onDelete: 'restrict' }),
    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_ai_forbidden_topics_key_version').on(table.topicKey, table.version),
    check('ck_ai_forbidden_topics_action_block', sql`${table.action} = 'BLOCK'`),
  ],
);

export type AiForbiddenTopicRow = typeof aiForbiddenTopics.$inferSelect;
