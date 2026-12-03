import { sql } from 'drizzle-orm';
import { index, integer, jsonb, pgTable, smallint, varchar } from 'drizzle-orm/pg-core';

import { onboardingFlowSchema } from '@movivo/shared';

import {
  bytea,
  checkOneOf,
  eventTimestamp,
  primaryKeyColumn,
  timestampColumns,
  userIdColumn,
} from './_shared';
import { anamnesisStatusEnum, parqStateEnum, subscriptionPlanEnum } from './enums';
import { users } from './users';

export const anamnesisSessions = pgTable(
  'anamnesis_sessions',
  {
    id: primaryKeyColumn(),

    userId: userIdColumn().references(() => users.id, { onDelete: 'cascade' }),

    token: varchar('token', { length: 64 }).notNull().unique(),

    status: anamnesisStatusEnum('status').notNull().default('IN_PROGRESS'),

    lastStep: smallint('last_block').notNull().default(1),

    dataBlock1: jsonb('data_block_1'),

    dataBlock2: bytea('data_block_2'),

    dataBlock3: jsonb('data_block_3'),

    phoneE164: varchar('phone_e164', { length: 20 }),

    phoneVerifiedAt: eventTimestamp('phone_verified_at'),

    phoneCodeHash: varchar('phone_code_hash', { length: 64 }),
    phoneCodeExpiresAt: eventTimestamp('phone_code_expires_at'),
    phoneCodeAttempts: integer('phone_code_attempts').notNull().default(0),
    phoneCodeSentAt: eventTimestamp('phone_code_sent_at'),
    phoneCodeSendCount: integer('phone_code_send_count').notNull().default(0),

    utmSource: varchar('utm_source', { length: 120 }),
    utmMedium: varchar('utm_medium', { length: 120 }),
    utmCampaign: varchar('utm_campaign', { length: 120 }),
    utmContent: varchar('utm_content', { length: 120 }),
    referrerHost: varchar('referrer_host', { length: 253 }),
    referralCode: varchar('referral_code', { length: 40 }),
    couponCode: varchar('coupon_code', { length: 24 }),
    firstTouchAt: eventTimestamp('first_touch_at'),

    primaryGoal: varchar('primary_goal', { length: 30 }),

    selectedPlan: subscriptionPlanEnum('selected_plan').notNull().default('MONTHLY'),

    parqState: parqStateEnum('parq_state'),

    expiresAt: eventTimestamp('expires_at').notNull(),

    submittedAt: eventTimestamp('submitted_at'),

    flow: varchar('flow', { length: 16 }).notNull().default('INITIAL'),
    blocks: jsonb('blocks')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    sensitive: bytea('sensitive'),
    completedSteps: jsonb('completed_steps')
      .$type<number[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),

    ...timestampColumns,
  },
  (table) => [
    index('idx_anamnesis_sessions_user').on(table.userId, table.createdAt),
    index('idx_anamnesis_sessions_status').on(table.status),
    index('idx_anamnesis_sessions_expires_at').on(table.expiresAt),
    index('idx_anamnesis_sessions_phone_code').on(table.phoneE164, table.phoneCodeSentAt),
    checkOneOf('ck_anamnesis_sessions_flow', table.flow, onboardingFlowSchema.options),
  ],
);

export type AnamnesisSessionRow = typeof anamnesisSessions.$inferSelect;
export type NewAnamnesisSessionRow = typeof anamnesisSessions.$inferInsert;
