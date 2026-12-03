import { sql } from 'drizzle-orm';
import { bigint, boolean, check, pgTable, text, timestamp, varchar } from 'drizzle-orm/pg-core';

import { bytea, primaryKeyColumn, timestampColumns } from './_shared';
import { staffRoleEnum, staffStatusEnum } from './enums';

export const staff = pgTable(
  'staff',
  {
    id: primaryKeyColumn(),

    email: varchar('email', { length: 255 }).notNull().unique(),

    phoneNumber: varchar('phone_number', { length: 20 }).notNull().unique(),

    name: varchar('name', { length: 255 }),

    avatarPath: varchar('avatar_path', { length: 512 }),

    passwordHash: text('password_hash').notNull(),

    mfaSecretCipher: bytea('mfa_secret_cipher'),
    mfaEnabledAt: timestamp('mfa_enabled_at', { withTimezone: true }),
    mfaLastStep: bigint('mfa_last_step', { mode: 'number' }),
    notificationsReadAt: timestamp('notifications_read_at', { withTimezone: true }),
    mfaRecoveryHashes: text('mfa_recovery_hashes').array(),

    role: staffRoleEnum('role').notNull(),
    status: staffStatusEnum('status').notNull().default('ACTIVE'),

    council: varchar('council', { length: 4 }).notNull().default('CREF'),

    councilNumber: varchar('council_number', { length: 30 }),
    councilRegion: varchar('council_region', { length: 2 }),
    councilActive: boolean('council_active').notNull().default(false),

    ...timestampColumns,
  },
  (t) => [check('ck_staff_council', sql`${t.council} in ('CREF', 'CRN', 'CRM')`)],
);

export type StaffRow = typeof staff.$inferSelect;
export type NewStaffRow = typeof staff.$inferInsert;
