import { sql } from 'drizzle-orm';
import { boolean, index, integer, jsonb, pgTable, text, uuid, varchar } from 'drizzle-orm/pg-core';

import { primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { messageDirectionEnum, messageTypeEnum } from './enums';
import { users } from './users';

export type ConversationOrigin = 'STUDENT' | 'AGENT' | 'SYSTEM' | 'PROFESSIONAL';
export type ConversationMediaStatus = 'PENDING' | 'READY' | 'FAILED';

export const conversations = pgTable(
  'conversations',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),

    direction: messageDirectionEnum('direction').notNull(),
    messageType: messageTypeEnum('message_type').notNull().default('TEXT'),

    content: text('content').notNull(),

    whatsappMsgId: varchar('whatsapp_msg_id', { length: 255 }).unique(),

    aiJobId: uuid('ai_job_id'),

    modelUsed: varchar('model_used', { length: 50 }),

    latencyMs: integer('latency_ms'),

    validationPassed: boolean('validation_passed'),

    origin: varchar('origin', { length: 16 }).$type<ConversationOrigin>(),

    sourceType: varchar('source_type', { length: 40 }),

    ragSources: jsonb('rag_sources').$type<
      Array<{
        chunkId: string;
        documentId: string | null;
        title: string;
        sourceUrl?: string;
        documentVersion?: number;
        documentSha256?: string;
        publicationEventId?: string;
        evidenceId?: string;
        claimIds?: string[];
        verifierModel?: string;
      }>
    >(),

    mirror: boolean('mirror').notNull().default(false),

    hiddenInPanel: boolean('hidden_in_panel').notNull().default(false),

    mediaPath: varchar('media_path', { length: 80 }),
    mediaMime: varchar('media_mime', { length: 100 }),
    mediaBytes: integer('media_bytes'),
    mediaSeconds: integer('media_seconds'),
    mediaStatus: varchar('media_status', { length: 8 }).$type<ConversationMediaStatus>(),

    ...timestampColumns,
  },
  (table) => [
    index('idx_conversations_user_created_at').on(table.userId, table.createdAt),
    index('idx_conversations_created_at').on(table.createdAt),
    index('idx_conversations_user_blocked')
      .on(table.userId, table.createdAt)
      .where(sql`${table.validationPassed} = false`),
  ],
);

export type ConversationRow = typeof conversations.$inferSelect;
export type NewConversationRow = typeof conversations.$inferInsert;
