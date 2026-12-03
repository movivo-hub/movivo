import { index, integer, jsonb, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core';

import type {
  ContraindicationTag,
  ExerciseLevel,
  ExerciseLocation,
  ExerciseMeasurement,
  MovementPattern,
} from '../../../modules/catalog/exercises/exercise-catalog';
import { eventTimestamp, primaryKeyColumn } from './_shared';
import { staff } from './staff';

export const exerciseCatalogEntryStatusEnum = pgEnum('exercise_catalog_entry_status', [
  'PUBLISHED',
  'RETIRED',
]);

export const exerciseCatalogEntries = pgTable(
  'exercise_catalog_entries',
  {
    id: primaryKeyColumn(),
    exerciseKey: text('exercise_key').notNull(),
    name: text('name').notNull(),
    pattern: text('pattern').notNull().$type<MovementPattern>(),
    muscleGroups: jsonb('muscle_groups').$type<string[]>().notNull(),
    equipment: jsonb('equipment').$type<string[]>().notNull(),
    locations: jsonb('locations').$type<ExerciseLocation[]>().notNull(),
    minLevel: text('min_level').notNull().$type<ExerciseLevel>(),
    levels: jsonb('levels').$type<ExerciseLevel[]>(),
    contraindicatedFor: jsonb('contraindicated_for').$type<ContraindicationTag[]>().notNull(),
    substitutes: jsonb('substitutes').$type<string[]>().notNull(),
    measurement: text('measurement').$type<ExerciseMeasurement>(),
    durationSecondsRange: jsonb('duration_seconds_range').$type<{
      min: number;
      max: number;
    } | null>(),
    minRestSeconds: integer('min_rest_seconds'),
    videoUrl: text('video_url'),
    version: integer('version').notNull(),
    status: exerciseCatalogEntryStatusEnum('status').notNull().default('PUBLISHED'),
    changeNote: text('change_note').notNull(),
    createdBy: uuid('created_by').references(() => staff.id, { onDelete: 'restrict' }),
    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
  },
  (table) => [
    unique('uq_exercise_catalog_entries_key_version').on(table.exerciseKey, table.version),
    index('idx_exercise_catalog_entries_pattern').on(table.pattern),
  ],
);

export type ExerciseCatalogEntryRow = typeof exerciseCatalogEntries.$inferSelect;
