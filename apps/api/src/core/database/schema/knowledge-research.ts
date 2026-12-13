import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { checkOneOf, eventTimestamp, primaryKeyColumn, timestampColumns } from './_shared';
import { knowledgeDocuments } from './knowledge-documents';
import { staff } from './staff';

export const KNOWLEDGE_GAP_DOMAINS = ['TRAINING', 'NUTRITION'] as const;
export const KNOWLEDGE_GAP_ORIGINS = ['PROTOCOL', 'STAFF'] as const;
export const KNOWLEDGE_GAP_STATUSES = ['OPEN', 'RESEARCHED'] as const;
export const KNOWLEDGE_SUGGESTION_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;

export const knowledgeGaps = pgTable(
  'knowledge_gaps',
  {
    id: primaryKeyColumn(),
    query: varchar('query', { length: 200 }).notNull(),
    concern: varchar('concern', { length: 300 }).notNull(),
    domain: varchar('domain', { length: 16 }).notNull(),
    origin: varchar('origin', { length: 16 }).notNull().default('PROTOCOL'),
    status: varchar('status', { length: 16 }).notNull().default('OPEN'),
    occurrences: integer('occurrences').notNull().default(1),
    lastSeenAt: eventTimestamp('last_seen_at').notNull().defaultNow(),
    researchedAt: eventTimestamp('researched_at'),
    createdAt: timestampColumns.createdAt,
  },
  (t) => [
    unique('uq_knowledge_gaps_query').on(t.query),
    index('idx_knowledge_gaps_status').on(t.status, t.occurrences),
    checkOneOf('ck_knowledge_gaps_domain', t.domain, KNOWLEDGE_GAP_DOMAINS),
    checkOneOf('ck_knowledge_gaps_origin', t.origin, KNOWLEDGE_GAP_ORIGINS),
    checkOneOf('ck_knowledge_gaps_status', t.status, KNOWLEDGE_GAP_STATUSES),
  ],
);

export const knowledgeSuggestions = pgTable(
  'knowledge_suggestions',
  {
    id: primaryKeyColumn(),
    gapId: uuid('gap_id').references(() => knowledgeGaps.id, { onDelete: 'set null' }),
    source: varchar('source', { length: 16 }).notNull().default('PUBMED'),
    externalId: varchar('external_id', { length: 32 }).notNull(),
    title: varchar('title', { length: 500 }).notNull(),
    authors: varchar('authors', { length: 300 }).notNull().default(''),
    journal: varchar('journal', { length: 300 }).notNull().default(''),
    year: integer('year'),
    publicationType: varchar('publication_type', { length: 80 }).notNull().default(''),
    url: varchar('url', { length: 300 }).notNull(),
    summary: text('summary').notNull(),
    keyPoints: jsonb('key_points').$type<string[]>().notNull().default([]),
    status: varchar('status', { length: 16 }).notNull().default('PENDING'),
    documentId: uuid('document_id').references(() => knowledgeDocuments.id, {
      onDelete: 'set null',
    }),
    reviewedBy: uuid('reviewed_by').references(() => staff.id, { onDelete: 'set null' }),
    reviewedAt: eventTimestamp('reviewed_at'),
    reviewNote: varchar('review_note', { length: 500 }),
    createdAt: timestampColumns.createdAt,
  },
  (t) => [
    unique('uq_knowledge_suggestions_source').on(t.source, t.externalId),
    index('idx_knowledge_suggestions_status').on(t.status, t.createdAt),
    checkOneOf('ck_knowledge_suggestions_source', t.source, ['PUBMED']),
    checkOneOf('ck_knowledge_suggestions_status', t.status, KNOWLEDGE_SUGGESTION_STATUSES),
    check(
      'ck_knowledge_suggestions_summary_length',
      sql`char_length(${t.summary}) BETWEEN 1 AND 3000`,
    ),
  ],
);
