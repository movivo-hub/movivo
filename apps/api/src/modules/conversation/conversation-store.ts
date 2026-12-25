import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';

import { HealthCipherService } from '../../core/database/health-cipher.service';
import { conversations, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { ConversationEventsService } from '../../core/event-bus/conversation-events.service';
import { GUARDED_TURN } from '../student-state/conversation-window';
import { withoutEmDash } from '../../core/text/punctuation';

const RECENT_TURNS = 40;

@Injectable()
export class ConversationStore {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly events: ConversationEventsService,
  ) {}

  async persistTurn(input: {
    userId: string;
    direction: 'INBOUND' | 'OUTBOUND';
    content: string;
    validationPassed?: boolean;
    modelUsed?: string | null;
    sourceType?: string;
  }): Promise<string | null> {
    const text = input.direction === 'OUTBOUND' ? withoutEmDash(input.content) : input.content;
    const content = await this.cipher.encryptText(text);
    const [saved] = await this.db.runAsUser(input.userId, 'USER', (tx) =>
      tx
        .insert(conversations)
        .values({
          userId: input.userId,
          direction: input.direction,
          origin: input.direction === 'INBOUND' ? 'STUDENT' : 'AGENT',
          hiddenInPanel: input.direction === 'INBOUND',
          content,
          validationPassed: input.validationPassed ?? null,
          modelUsed: input.modelUsed ?? null,
          sourceType: input.sourceType ?? null,
        })
        .returning({ id: conversations.id }),
    );
    if (input.direction === 'OUTBOUND') this.events.emitMessage(input.userId, 'OUTBOUND');
    return saved?.id ?? null;
  }

  async markGuarded(userId: string, turnId: string): Promise<void> {
    await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .update(conversations)
        .set({ sourceType: GUARDED_TURN })
        .where(and(eq(conversations.id, turnId), eq(conversations.userId, userId))),
    );
  }

  async recentTurns(
    userId: string,
    since: Date,
  ): Promise<Array<{ direction: 'INBOUND' | 'OUTBOUND'; text: string; at: Date }>> {
    const rows = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          direction: conversations.direction,
          content: conversations.content,
          at: conversations.createdAt,
        })
        .from(conversations)
        .where(
          and(
            eq(conversations.userId, userId),
            eq(conversations.mirror, false),
            gte(conversations.createdAt, since),
          ),
        )
        .orderBy(desc(conversations.createdAt))
        .limit(RECENT_TURNS),
    );
    const turns = [];
    for (const row of rows.reverse()) {
      turns.push({
        direction: row.direction,
        text: await this.cipher.decryptText(row.content),
        at: row.at,
      });
    }
    return turns;
  }

  async loadUser(userId: string): Promise<{ firstName: string | null; timezone: string }> {
    const [user] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ name: users.name, timezone: users.timezone })
        .from(users)
        .where(eq(users.id, userId)),
    );
    return {
      firstName: user?.name?.trim().split(/\s+/)[0] ?? null,
      timezone: user?.timezone ?? 'America/Sao_Paulo',
    };
  }
}
