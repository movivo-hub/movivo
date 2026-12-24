import { sql } from 'drizzle-orm';

import { scrubContacts } from '../ai/pii-scrubber';
import { knowledgeGaps } from '../database/schema';
import type { TenantTransaction } from '../database/tenant-database.service';

export const GAP_REOPEN_DAYS = 90;

export interface KnowledgeGapInput {
  query: string;
  concern: string;
  domain: 'TRAINING' | 'NUTRITION';
  origin?: 'PROTOCOL' | 'STAFF';
}

const clean = (text: string, max: number) =>
  scrubContacts(text).replace(/\s+/g, ' ').trim().slice(0, max);

export async function recordKnowledgeGap(
  tx: TenantTransaction,
  gap: KnowledgeGapInput,
): Promise<string | null> {
  const query = clean(gap.query, 200).toLowerCase();
  const concern = clean(gap.concern, 300);
  if (query.length < 8 || concern.length === 0) return null;
  const [row] = await tx
    .insert(knowledgeGaps)
    .values({ query, concern, domain: gap.domain, origin: gap.origin ?? 'PROTOCOL' })
    .onConflictDoUpdate({
      target: knowledgeGaps.query,
      set: {
        occurrences: sql`${knowledgeGaps.occurrences} + 1`,
        lastSeenAt: sql`now()`,
        status: sql`CASE WHEN ${knowledgeGaps.researchedAt} < now() - make_interval(days => ${GAP_REOPEN_DAYS}) THEN 'OPEN' ELSE ${knowledgeGaps.status} END`,
      },
    })
    .returning({ id: knowledgeGaps.id });
  return row?.id ?? null;
}
