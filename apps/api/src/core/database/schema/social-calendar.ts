import {
  bigint,
  date,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';

import { bytea, eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const socialPosts = pgTable(
  'social_posts',
  {
    id: primaryKeyColumn(),
    title: text('title').notNull(),
    networks: text('networks').array().notNull().default([]),
    format: text('format').notNull().default('FEED'),
    status: text('status').notNull().default('DRAFT'),
    pillar: text('pillar'),
    scheduledAt: eventTimestamp('scheduled_at'),
    caption: text('caption').notNull().default(''),
    hashtags: text('hashtags').notNull().default(''),
    notes: text('notes').notNull().default(''),
    assigneeId: uuid('assignee_id').references(() => staff.id, { onDelete: 'set null' }),
    publishedLinks: jsonb('published_links').$type<Record<string, string>>().notNull().default({}),
    publishedAt: eventTimestamp('published_at'),
    createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'set null' }),
    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
    updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
    deletedAt: eventTimestamp('deleted_at'),
  },
  (table) => [index('idx_social_posts_scheduled').on(table.scheduledAt)],
);

export const socialProfiles = pgTable('social_profiles', {
  network: text('network').primaryKey(),
  name: text('name').notNull(),
  icon: text('icon').notNull().default('GENERIC'),
  captionLimit: integer('caption_limit').notNull().default(2200),
  position: integer('position').notNull().default(0),
  handle: text('handle'),
  url: text('url'),
  notes: text('notes'),
  archivedAt: eventTimestamp('archived_at'),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
});

export const socialProfileMetrics = pgTable(
  'social_profile_metrics',
  {
    id: primaryKeyColumn(),
    network: text('network')
      .notNull()
      .references(() => socialProfiles.network, { onDelete: 'cascade' }),
    month: date('month').notNull(),
    followers: integer('followers'),
    reach: bigint('reach', { mode: 'number' }),
    engagement: bigint('engagement', { mode: 'number' }),
    createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'set null' }),
    updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
  },
  (table) => [unique('uq_social_profile_metrics_month').on(table.network, table.month)],
);

export const socialMediaAssets = pgTable('social_media_assets', {
  id: primaryKeyColumn(),
  title: text('title').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  sha256: varchar('sha256', { length: 64 }).notNull(),
  uploadedBy: uuid('uploaded_by').references(() => staff.id, { onDelete: 'set null' }),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  deletedAt: eventTimestamp('deleted_at'),
});

export const socialMediaBlobs = pgTable('social_media_blobs', {
  assetId: uuid('asset_id')
    .primaryKey()
    .references(() => socialMediaAssets.id, { onDelete: 'cascade' }),
  payload: bytea('payload').notNull(),
});

export const socialPostMedia = pgTable(
  'social_post_media',
  {
    postId: uuid('post_id')
      .notNull()
      .references(() => socialPosts.id, { onDelete: 'cascade' }),
    assetId: uuid('asset_id')
      .notNull()
      .references(() => socialMediaAssets.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
  },
  (table) => [primaryKey({ name: 'social_post_media_pk', columns: [table.postId, table.assetId] })],
);

export type SocialPostRow = typeof socialPosts.$inferSelect;
