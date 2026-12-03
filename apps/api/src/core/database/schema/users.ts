import { boolean, index, pgTable, varchar } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn, timestampColumns } from './_shared';
import { biologicalSexEnum, userRoleEnum, userStatusEnum } from './enums';

export const users = pgTable(
  'users',
  {
    id: primaryKeyColumn(),

    phoneNumber: varchar('phone_number', { length: 20 }).notNull().unique(),

    name: varchar('name', { length: 255 }),

    email: varchar('email', { length: 255 }).notNull().unique(),

    avatarPath: varchar('avatar_path', { length: 512 }),

    whatsappName: varchar('whatsapp_name', { length: 255 }),

    timezone: varchar('timezone', { length: 64 }).notNull().default('America/Sao_Paulo'),

    biologicalSex: biologicalSexEnum('biological_sex'),

    status: userStatusEnum('status').notNull().default('ONBOARDING'),

    role: userRoleEnum('role').notNull().default('USER'),

    trialStartedAt: eventTimestamp('trial_started_at'),
    trialEndsAt: eventTimestamp('trial_ends_at'),

    anonymizedAt: eventTimestamp('anonymized_at'),

    requiresProfessionalReview: boolean('requires_professional_review').notNull().default(false),

    attendancePausedAt: eventTimestamp('attendance_paused_at'),

    conversationReadAt: eventTimestamp('conversation_read_at'),

    ...timestampColumns,
  },
  (table) => [
    index('idx_users_status').on(table.status),
    index('idx_users_trial_ends_at').on(table.trialEndsAt),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type NewUserRow = typeof users.$inferInsert;
