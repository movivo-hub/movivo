import { index, pgTable, uuid, varchar } from 'drizzle-orm/pg-core';

import { medicalExamStatusSchema } from '@movivo/shared';

import { bytea, checkOneOf, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { users } from './users';

export const medicalExams = pgTable(
  'medical_exams',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    mediaType: varchar('media_type', { length: 40 }).notNull(),
    file: bytea('file').notNull(),
    status: varchar('status', { length: 16 }).notNull().default('RECEIVED'),
    reading: bytea('reading'),
    comment: bytea('comment'),
    exceptionCaseId: uuid('exception_case_id'),
    ...timestampColumns,
  },
  (t) => [
    index('idx_medical_exams_user').on(t.userId, t.createdAt),
    checkOneOf('ck_medical_exams_status', t.status, medicalExamStatusSchema.options),
  ],
);
