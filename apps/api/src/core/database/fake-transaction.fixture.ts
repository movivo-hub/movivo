import type { TenantDatabase, TenantTransaction } from './tenant-database.service';

type Rows = readonly unknown[];

export interface FakeWrite {
  op: 'insert' | 'update' | 'delete';
  table: unknown;
  values: Record<string, unknown>;
}

function thenable(rowsOf: (from: unknown) => Rows, initial?: unknown): unknown {
  let from = initial;
  const link: unknown = new Proxy(
    {},
    {
      get: (_target, step) => {
        if (step === 'then') {
          const rows = rowsOf(from);
          return (done: (rows: Rows) => unknown, failed: (error: unknown) => unknown) =>
            Promise.resolve(rows).then(done, failed);
        }
        return (table: unknown) => {
          if (step === 'from') from = table;
          return link;
        };
      },
    },
  );
  return link;
}

export function fakeTransaction(answers: readonly (readonly [unknown, ...Rows[]])[] = []) {
  const queues = new Map(answers.map(([table, ...results]) => [table, [...results]]));
  const writes: FakeWrite[] = [];
  const next = (table: unknown): Rows => {
    const queue = queues.get(table) ?? [];
    return (queue.length > 1 ? queue.shift() : queue[0]) ?? [];
  };
  const write = (op: 'insert' | 'update', table: unknown) => (values: Record<string, unknown>) => {
    writes.push({ op, table, values });
    return thenable(() => [{ id: 'novo', ...values }]);
  };
  const tx = {
    select: () => thenable(next),
    selectDistinct: () => thenable(next),
    insert: (table: unknown) => ({ values: write('insert', table) }),
    update: (table: unknown) => ({ set: write('update', table) }),
    delete: (table: unknown) => {
      writes.push({ op: 'delete', table, values: {} });
      return thenable(() => next(table));
    },
  } as unknown as TenantTransaction;
  const db = {
    runAsUser: (_userId: string, _role: string, run: (tx: TenantTransaction) => unknown) =>
      Promise.resolve(run(tx)),
    runAsSystem: (run: (tx: TenantTransaction) => unknown) => Promise.resolve(run(tx)),
  } as unknown as TenantDatabase;
  const written = (table: unknown) => writes.filter((entry) => entry.table === table);
  return { tx, db, writes, written };
}
