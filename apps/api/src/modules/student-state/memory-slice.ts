import { and, desc, eq, inArray, isNull } from 'drizzle-orm';

import { studentMemories } from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { localDate } from '../../core/time/student-clock';

const MEMORY_LIMIT = 30;
export const MEMORY_USE_INTERVAL_MS = 24 * 60 * 60 * 1000;

interface MemoryUse {
  id: string;
  lastUsedAt: Date | null;
}

interface MemorySliceClock {
  now: Date;
  timezone: string;
}

type DecryptHealth = (content: Buffer) => Promise<string>;

export function memoriesDueForUse(rows: readonly MemoryUse[], now: Date): string[] {
  const cutoff = now.getTime() - MEMORY_USE_INTERVAL_MS;
  return rows
    .filter((row) => row.lastUsedAt === null || row.lastUsedAt.getTime() <= cutoff)
    .map((row) => row.id);
}

export async function readMemorySlice(
  tx: TenantTransaction,
  userId: string,
  clock: MemorySliceClock,
  healthAllowed: boolean,
  decrypt: DecryptHealth,
) {
  const rows = await tx
    .select({
      id: studentMemories.id,
      kind: studentMemories.kind,
      content: studentMemories.content,
      importance: studentMemories.importance,
      recordedAt: studentMemories.recordedAt,
      lastUsedAt: studentMemories.lastUsedAt,
    })
    .from(studentMemories)
    .where(and(eq(studentMemories.userId, userId), isNull(studentMemories.retiredAt)))
    .orderBy(desc(studentMemories.importance), desc(studentMemories.recordedAt))
    .limit(MEMORY_LIMIT);
  const delivered = rows.filter((row) => row.kind !== 'HEALTH_CONTEXT' || healthAllowed);
  const items = [];
  for (const row of delivered) {
    items.push({
      kind: row.kind,
      importance: row.importance,
      since: localDate(row.recordedAt, clock.timezone),
      text: await decrypt(row.content),
    });
  }
  const due = memoriesDueForUse(delivered, clock.now);
  if (due.length > 0) {
    await tx
      .update(studentMemories)
      .set({ lastUsedAt: clock.now })
      .where(and(eq(studentMemories.userId, userId), inArray(studentMemories.id, due)));
  }
  return { items };
}
