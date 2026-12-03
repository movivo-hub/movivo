import { photoAngleSchema } from '@movivo/shared';
import { integer, pgTable, unique, uuid, varchar } from 'drizzle-orm/pg-core';

import { bytea, checkOneOf, primaryKeyColumn, timestampColumns, userIdColumn } from './_shared';
import { anamnesisSessions } from './anamnesis-sessions';
import { users } from './users';

export const PHOTO_FORMATS = ['jpeg', 'png', 'webp'] as const;
export type PhotoFormat = (typeof PHOTO_FORMATS)[number];

export const ANAMNESIS_PHOTO_PATH_PREFIX = 'anamnesis-photo:';

export const anamnesisSessionPhotos = pgTable(
  'anamnesis_session_photos',
  {
    id: primaryKeyColumn(),
    userId: userIdColumn().references(() => users.id, { onDelete: 'cascade' }),
    anamnesisSessionId: uuid('anamnesis_session_id')
      .notNull()
      .references(() => anamnesisSessions.id, { onDelete: 'cascade' }),
    angle: varchar('angle', { length: 8 }).notNull(),
    format: varchar('format', { length: 8 }).notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    content: bytea('content').notNull(),
    ...timestampColumns,
  },
  (t) => [
    unique('uq_anamnesis_session_photos_angle').on(t.anamnesisSessionId, t.angle),
    checkOneOf('ck_anamnesis_session_photos_angle', t.angle, photoAngleSchema.options),
    checkOneOf('ck_anamnesis_session_photos_format', t.format, PHOTO_FORMATS),
  ],
);
