import { and, asc, desc, eq, gt, gte, lt } from 'drizzle-orm';

import { conversationSummaries, conversations } from '../../core/database/schema';
import { hasToolMarkup } from '../../core/ai/tool-wire';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { localDateTime } from '../../core/time/student-clock';

export const WINDOW_TURNS = 30;
export const WINDOW_HOURS = 72;
export const COACH_TURN_CHARS = 2_000;
export const STUDENT_TURN_CHARS = 1_500;
export const SUMMARY_BATCH = 60;
export const GUARDED_TURN = 'GUARDED_TURN';
const HOUR_MS = 3_600_000;

type DecryptText = (content: string) => Promise<string>;
type DecryptHealth = (content: Buffer) => Promise<string>;

export interface WindowTurn {
  from: 'student' | 'coach';
  at: string;
  text: string;
  guarded?: true;
}

export interface WindowClock {
  now: Date;
  timezone: string | null;
}

export interface ConversationWindow {
  turns: WindowTurn[];
  summary: string | null;
}

interface StoredTurn {
  direction: string;
  content: string;
  at: Date;
  sourceType?: string | null;
}

async function turnOf(
  row: StoredTurn,
  timezone: string | null,
  decrypt: DecryptText,
): Promise<WindowTurn> {
  const from = row.direction === 'INBOUND' ? 'student' : 'coach';
  const text = await decrypt(row.content);
  return {
    from,
    at: localDateTime(row.at, timezone),
    text: text.slice(0, from === 'student' ? STUDENT_TURN_CHARS : COACH_TURN_CHARS),
  };
}

const turnColumns = {
  direction: conversations.direction,
  content: conversations.content,
  at: conversations.createdAt,
  sourceType: conversations.sourceType,
};

const readable = (turns: readonly WindowTurn[]) =>
  turns.filter((turn) => turn.from === 'student' || !hasToolMarkup(turn.text));

export function windowStart(now: Date): Date {
  return new Date(now.getTime() - WINDOW_HOURS * HOUR_MS);
}

async function windowRows(tx: TenantTransaction, userId: string, now: Date) {
  const rows = await tx
    .select(turnColumns)
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        eq(conversations.mirror, false),
        gte(conversations.createdAt, windowStart(now)),
      ),
    )
    .orderBy(desc(conversations.createdAt))
    .limit(WINDOW_TURNS);
  return rows.reverse();
}

export async function readSummary(
  tx: TenantTransaction,
  userId: string,
): Promise<{ content: Buffer; coveredUntil: Date } | null> {
  const [row] = await tx
    .select({
      content: conversationSummaries.content,
      coveredUntil: conversationSummaries.coveredUntil,
    })
    .from(conversationSummaries)
    .where(eq(conversationSummaries.userId, userId));
  return row ?? null;
}

export async function readConversationWindow(
  tx: TenantTransaction,
  userId: string,
  clock: WindowClock,
  healthAllowed: boolean,
  decrypt: { text: DecryptText; health: DecryptHealth },
): Promise<ConversationWindow> {
  if (!healthAllowed) return { turns: [], summary: null };
  const rows = await windowRows(tx, userId, clock.now);
  const turns = await Promise.all(
    rows.map(async (row): Promise<WindowTurn> => {
      const turn = await turnOf(row, clock.timezone, decrypt.text);
      return row.sourceType === GUARDED_TURN ? { ...turn, guarded: true } : turn;
    }),
  );
  const stored = await readSummary(tx, userId);
  return { turns: readable(turns), summary: stored ? await decrypt.health(stored.content) : null };
}

export async function turnsOutsideWindow(
  tx: TenantTransaction,
  userId: string,
  clock: WindowClock,
  coveredUntil: Date | null,
  decrypt: DecryptText,
): Promise<{ turns: WindowTurn[]; until: Date | null }> {
  const inWindow = await windowRows(tx, userId, clock.now);
  const firstInWindow = inWindow[0]?.at ?? clock.now;
  const rows = await tx
    .select(turnColumns)
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, userId),
        eq(conversations.mirror, false),
        lt(conversations.createdAt, firstInWindow),
        ...(coveredUntil ? [gt(conversations.createdAt, coveredUntil)] : []),
      ),
    )
    .orderBy(coveredUntil ? asc(conversations.createdAt) : desc(conversations.createdAt))
    .limit(SUMMARY_BATCH);
  const ordered = coveredUntil ? rows : [...rows].reverse();
  const turns = await Promise.all(ordered.map((row) => turnOf(row, clock.timezone, decrypt)));
  return { turns: readable(turns), until: ordered.at(-1)?.at ?? null };
}
