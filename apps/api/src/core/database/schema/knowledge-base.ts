import { index, integer, pgTable, text, unique, uuid, varchar } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns } from './_shared';
import { knowledgeDocuments } from './knowledge-documents';
import { embeddingVector } from './vector';

export { EMBEDDING_DIMENSIONS, embeddingVector } from './vector';

export const knowledgeBase = pgTable(
  'knowledge_base',
  {
    id: primaryKeyColumn(),
    documentId: uuid('document_id').references(() => knowledgeDocuments.id, {
      onDelete: 'restrict',
    }),
    chunkIndex: integer('chunk_index'),
    chunkText: text('chunk_text').notNull(),
    embedding: embeddingVector('embedding').notNull(),
    topic: varchar('topic', { length: 60 }).notNull(),
    title: varchar('title', { length: 200 }).notNull(),
    sourceUrl: varchar('source_url', { length: 500 }),
    reliability: integer('reliability').notNull().default(3),
    publishedAt: eventTimestamp('published_at'),
    ...timestampColumns,
  },
  (table) => [
    index('idx_knowledge_base_topic').on(table.topic),
    unique('uq_knowledge_base_document_chunk').on(table.documentId, table.chunkIndex),
  ],
);

export type KnowledgeChunkRow = typeof knowledgeBase.$inferSelect;
export type NewKnowledgeChunkRow = typeof knowledgeBase.$inferInsert;
