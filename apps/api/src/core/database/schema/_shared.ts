import { sql } from 'drizzle-orm';
import { type AnyPgColumn, check, customType, timestamp, uuid } from 'drizzle-orm/pg-core';

export const bytea = customType<{ data: Buffer; default: false }>({
  dataType() {
    return 'bytea';
  },
});

export const primaryKeyColumn = () =>
  uuid('id')
    .primaryKey()
    .default(sql`gen_random_uuid()`);

export const timestampColumns = {
  createdAt: timestamp('created_at', { withTimezone: true, mode: 'date' }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'date' })
    .notNull()
    .defaultNow()
    .$onUpdate(() => new Date()),
};

export const eventTimestamp = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'date' });

export const userIdColumn = () => uuid('user_id');

export function checkOneOf(name: string, column: AnyPgColumn, values: readonly string[]) {
  for (const value of values) {
    if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(value)) {
      throw new Error(`checkOneOf(${name}): valor de enum inválido "${value}".`);
    }
  }
  return check(
    name,
    sql`${column} in (${sql.join(
      values.map((value) => sql`${value}`),
      sql`, `,
    )})`.inlineParams(),
  );
}
