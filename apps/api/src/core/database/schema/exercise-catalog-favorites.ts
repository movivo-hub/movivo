import { pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const exerciseCatalogFavorites = pgTable(
  'exercise_catalog_favorites',
  {
    id: primaryKeyColumn(),
    exerciseKey: text('exercise_key').notNull(),
    favoritedBy: uuid('favorited_by')
      .notNull()
      .references(() => staff.id, { onDelete: 'restrict' }),
    favoritedAt: eventTimestamp('favorited_at').notNull().defaultNow(),
  },
  (table) => [unique('uq_exercise_catalog_favorites_key').on(table.exerciseKey)],
);

export type ExerciseCatalogFavoriteRow = typeof exerciseCatalogFavorites.$inferSelect;
