import { Injectable } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import { HealthConsentService } from '../../core/database/health-consent.service';
import { conversationSummaries } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { readSummary, turnsOutsideWindow } from '../student-state/conversation-window';
import { readStudentAccount } from '../student-state/student-account';
import { StudentStateReader } from '../student-state/student-state.reader';
import { conversationSummaryTask } from './conversation-summary-task';

export type ConversationSummaryResult =
  | { status: 'SKIPPED'; reason: 'LEGACY' | 'NO_CONSENT' | 'NOTHING_NEW' | 'NO_VALID_SUMMARY' }
  | { status: 'SUMMARIZED'; turns: number };

@Injectable()
export class ConversationSummaryService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly cipher: HealthCipherService,
    private readonly consent: HealthConsentService,
    private readonly runner: AgentRunner,
    private readonly flags: BehaviorFlagsReader,
    private readonly state: StudentStateReader,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ConversationSummaryService.name);
  }

  async refresh(userId: string, now: Date = new Date()): Promise<ConversationSummaryResult> {
    if ((await this.flags.current()).conversationContext !== 'turns') {
      return { status: 'SKIPPED', reason: 'LEGACY' };
    }
    if (!(await this.consent.hasActiveForUser(userId))) {
      return { status: 'SKIPPED', reason: 'NO_CONSENT' };
    }
    const pending = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const { timezone } = await readStudentAccount(tx, userId);
      const stored = await readSummary(tx, userId);
      const outside = await turnsOutsideWindow(
        tx,
        userId,
        { now, timezone },
        stored?.coveredUntil ?? null,
        (c) => this.cipher.decryptText(c),
      );
      return { stored, ...outside };
    });
    if (!pending.until || pending.turns.length === 0) {
      return { status: 'SKIPPED', reason: 'NOTHING_NEW' };
    }
    const previous = pending.stored
      ? await this.cipher.decryptHealth(pending.stored.content)
      : null;
    let summary: string;
    try {
      summary = (
        await this.runner.run(
          conversationSummaryTask,
          {
            previous,
            turns: pending.turns.map(({ from, at, text }) => ({ from, at, text })),
          },
          {
            userId,
            sources: {
              methodology: async () => ({ text: '', versions: {} }),
              state: (slices) => this.state.read(userId, slices, now),
            },
          },
        )
      ).output.summary;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId }, 'resumo da conversa sem saída válida');
      return { status: 'SKIPPED', reason: 'NO_VALID_SUMMARY' };
    }
    const content = await this.cipher.encryptHealth(summary);
    const coveredUntil = pending.until;
    await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .insert(conversationSummaries)
        .values({ userId, content, coveredUntil })
        .onConflictDoUpdate({
          target: conversationSummaries.userId,
          set: { content, coveredUntil, updatedAt: now },
        }),
    );
    this.logger.info(
      { event: 'conversation_summarized', userId, turns: pending.turns.length },
      'resumo da conversa atualizado',
    );
    return { status: 'SUMMARIZED', turns: pending.turns.length };
  }
}
