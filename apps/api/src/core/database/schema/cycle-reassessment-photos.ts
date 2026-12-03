import { photoAngleSchema } from '@movivo/shared';
import { integer, pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core';

import { bytea, checkOneOf, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { PHOTO_FORMATS } from './anamnesis-session-photos';
import { cycleReassessments } from './cycle-reassessments';
import { users } from './users';

export const REASSESSMENT_PHOTO_PATH_PREFIX = 'reassessment-photo:';

export const cycleReassessmentPhotos = pgTable(
  'cycle_reassessment_photos',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn()
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    reassessmentId: uuid('reassessment_id')
      .notNull()
      .references(() => cycleReassessments.id, { onDelete: 'cascade' }),
    angle: varchar('angle', { length: 8 }).notNull(),
    format: varchar('format', { length: 8 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    content: bytea('content').notNull(),
    ...timestampColumns,
  },
  (t) => [
    unique('uq_cycle_reassessment_photos_angle').on(t.reassessmentId, t.angle),
    checkOneOf('ck_cycle_reassessment_photos_angle', t.angle, photoAngleSchema.options),
    checkOneOf('ck_cycle_reassessment_photos_format', t.format, PHOTO_FORMATS),
  ],
);
