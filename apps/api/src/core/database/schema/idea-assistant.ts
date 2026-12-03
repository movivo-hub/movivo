import { sql } from 'drizzle-orm';
import { boolean, char, jsonb, pgTable, text, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp } from './_shared';
import { staff } from './staff';

export interface StoredIdea {
  title: string;
  angle: string;
  format: string;
  pillar: string;
  savedPostId?: string | null;
}

export const mcpOauthClients = pgTable('mcp_oauth_clients', {
  clientId: text('client_id').primaryKey(),
  clientName: text('client_name').notNull(),
  redirectUris: text('redirect_uris').array().notNull(),
  clientSecretHash: char('client_secret_hash', { length: 64 }),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
});

export const mcpOauthGrants = pgTable('mcp_oauth_grants', {
  id: uuid('id').primaryKey().defaultRandom(),
  clientId: text('client_id')
    .notNull()
    .references(() => mcpOauthClients.clientId, { onDelete: 'cascade' }),
  staffId: uuid('staff_id')
    .notNull()
    .references(() => staff.id, { onDelete: 'cascade' }),
  scope: text('scope').notNull().default('marketing'),
  accessHash: char('access_hash', { length: 64 }).notNull().unique(),
  accessExpiresAt: eventTimestamp('access_expires_at').notNull(),
  refreshHash: char('refresh_hash', { length: 64 }).notNull().unique(),
  refreshExpiresAt: eventTimestamp('refresh_expires_at').notNull(),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  lastUsedAt: eventTimestamp('last_used_at'),
  revokedAt: eventTimestamp('revoked_at'),
});

export const ideaChats = pgTable('idea_chats', {
  id: uuid('id').primaryKey().defaultRandom(),
  title: text('title').notNull(),
  channel: text('channel').$type<'PANEL' | 'CONNECTOR'>().notNull(),
  clientName: text('client_name'),
  grantId: uuid('grant_id').references(() => mcpOauthGrants.id, { onDelete: 'set null' }),
  createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'set null' }),
  archivedAt: eventTimestamp('archived_at'),
  lastMessageAt: eventTimestamp('last_message_at').notNull().defaultNow(),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
});

export const ideaChatMessages = pgTable('idea_chat_messages', {
  id: uuid('id').primaryKey().defaultRandom(),
  chatId: uuid('chat_id')
    .notNull()
    .references(() => ideaChats.id, { onDelete: 'cascade' }),
  role: text('role').$type<'USER' | 'ASSISTANT' | 'TOOL'>().notNull(),
  content: text('content').notNull(),
  ideas: jsonb('ideas')
    .$type<StoredIdea[]>()
    .notNull()
    .default(sql`'[]'::jsonb`),
  model: text('model'),
  failed: boolean('failed').notNull().default(false),
  createdAt: eventTimestamp('created_at').notNull().defaultNow(),
});
