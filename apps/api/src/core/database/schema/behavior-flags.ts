import { behaviorFlagKeySchema } from '@movivo/shared';
import { pgTable, uuid, varchar } from 'drizzle-orm/pg-core';

import { checkOneOf, eventTimestamp } from './_shared';
import { staff } from './staff';

export const behaviorFlags = pgTable(
  'behavior_flags',
  {
    key: varchar('key', { length: 40 }).primaryKey(),
    value: varchar('value', { length: 16 }).notNull(),
    updatedBy: uuid('updated_by').references(() => staff.id, { onDelete: 'set null' }),
    createdAt: eventTimestamp('created_at').notNull().defaultNow(),
    updatedAt: eventTimestamp('updated_at').notNull().defaultNow(),
  },
  (t) => [checkOneOf('ck_behavior_flags_key', t.key, behaviorFlagKeySchema.options)],
);
