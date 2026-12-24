import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import type { AgentTask } from '../../core/agents/agent-task';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import {
  nutritionPlans,
  protocolGuidances,
  trainingPlans,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { recordKnowledgeGap } from '../../core/knowledge/knowledge-gaps';
import { KnowledgeRetrievalService } from '../../core/knowledge/knowledge-retrieval.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { StudentStateReader } from '../student-state/student-state.reader';
import {
  explanationDomains,
  explanationMessageTask,
  explanationTopicsTask,
  explanationWithMethodology,
  type ExplanationMessageInput,
  type ExplanationTopicsInput,
} from './tasks/explanation';

export const EXPLAINED_LOOKBACK_DAYS = 120;
const EVIDENCE_PER_TOPIC = 3;

export interface ComposedGuidance {
  concerns: string[];
  message: string;
  sourceIds: string[];
}

export interface PendingGuidance {
  id: string;
  message: string;
}

export function guidanceNote(guidance: ComposedGuidance): string {
  return `Orientação ao aluno na entrega (por mensagem, com base científica): ${guidance.concerns.join('; ')}.`;
}

@Injectable()
export class ProtocolGuidanceService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly retrieval: KnowledgeRetrievalService,
    private readonly stateReader: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly flags: BehaviorFlagsReader,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ProtocolGuidanceService.name);
  }

  async compose(
    userId: string,
    protocol: Omit<ExplanationTopicsInput, 'alreadyExplained'>,
    now: Date = new Date(),
  ): Promise<ComposedGuidance | null> {
    if (!this.retrieval.enabled) return null;
    try {
      const alreadyExplained = await this.explainedConcerns(userId, now);
      const { topics } = await this.run(explanationTopicsTask, userId, {
        ...protocol,
        alreadyExplained,
      });
      if (topics.length === 0) return null;
      const supported: ExplanationMessageInput['topics'] = [];
      for (const topic of topics) {
        const evidence = (await this.retrieval.evidenceFor(topic.query)).slice(
          0,
          EVIDENCE_PER_TOPIC,
        );
        if (evidence.length > 0) {
          supported.push({ ...topic, evidence });
          continue;
        }
        await this.db.runAsSystem((tx) =>
          recordKnowledgeGap(tx, {
            query: topic.query,
            concern: topic.concern,
            domain: topic.domain,
          }),
        );
      }
      if (supported.length === 0) return null;
      const { conversationEngine } = await this.flags.current();
      const task =
        conversationEngine === 'agent'
          ? explanationWithMethodology(
              explanationDomains(
                supported,
                protocol.training?.sessions.map(({ modality }) => modality) ?? [],
              ),
            )
          : explanationMessageTask;
      const written = await this.run(task, userId, {
        firstName: await this.firstName(userId),
        topics: supported,
      });
      return {
        concerns: supported.map((topic) => topic.concern),
        message: written.message,
        sourceIds: written.sourceIds,
      };
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn(
        { userId, taskId: error.taskId },
        'orientação do protocolo sem texto válido; a entrega segue sem ela',
      );
      return null;
    }
  }

  async save(
    tx: TenantTransaction,
    userId: string,
    guidance: ComposedGuidance,
    plans: { trainingPlanId?: string; nutritionPlanId?: string },
  ): Promise<void> {
    await tx
      .update(protocolGuidances)
      .set({ status: 'SUPERSEDED' })
      .where(and(eq(protocolGuidances.userId, userId), eq(protocolGuidances.status, 'PENDING')));
    await tx.insert(protocolGuidances).values({
      userId,
      trainingPlanId: plans.trainingPlanId ?? null,
      nutritionPlanId: plans.nutritionPlanId ?? null,
      concerns: guidance.concerns,
      message: guidance.message,
      sourceIds: guidance.sourceIds,
    });
  }

  async pendingFor(userId: string): Promise<PendingGuidance | null> {
    return this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select({
          id: protocolGuidances.id,
          message: protocolGuidances.message,
          trainingPlanId: protocolGuidances.trainingPlanId,
          nutritionPlanId: protocolGuidances.nutritionPlanId,
        })
        .from(protocolGuidances)
        .where(and(eq(protocolGuidances.userId, userId), eq(protocolGuidances.status, 'PENDING')))
        .orderBy(desc(protocolGuidances.createdAt))
        .limit(1);
      if (!row) return null;
      const active = async (
        table: typeof trainingPlans | typeof nutritionPlans,
        id: string | null,
      ) => {
        if (!id) return true;
        const [plan] = await tx
          .select({ id: table.id })
          .from(table)
          .where(and(eq(table.id, id), eq(table.status, 'ACTIVE')))
          .limit(1);
        return plan !== undefined;
      };
      const ready =
        (await active(trainingPlans, row.trainingPlanId)) &&
        (await active(nutritionPlans, row.nutritionPlanId));
      return ready ? { id: row.id, message: row.message } : null;
    });
  }

  async markSent(id: string, now: Date = new Date()): Promise<void> {
    await this.db.runAsSystem((tx) =>
      tx
        .update(protocolGuidances)
        .set({ status: 'SENT', sentAt: now })
        .where(and(eq(protocolGuidances.id, id), eq(protocolGuidances.status, 'PENDING'))),
    );
  }

  private async explainedConcerns(userId: string, now: Date): Promise<string[]> {
    const since = new Date(now.getTime() - EXPLAINED_LOOKBACK_DAYS * 86_400_000);
    const rows = await this.db.runAsSystem((tx) =>
      tx
        .select({ concerns: protocolGuidances.concerns })
        .from(protocolGuidances)
        .where(
          and(
            eq(protocolGuidances.userId, userId),
            eq(protocolGuidances.status, 'SENT'),
            gte(protocolGuidances.createdAt, since),
          ),
        )
        .orderBy(desc(protocolGuidances.createdAt))
        .limit(5),
    );
    return [...new Set(rows.flatMap((row) => row.concerns))].slice(0, 10);
  }

  private async firstName(userId: string): Promise<string | null> {
    const [user] = await this.db.runAsSystem((tx) =>
      tx.select({ name: users.name }).from(users).where(eq(users.id, userId)).limit(1),
    );
    return user?.name?.trim().split(/\s+/)[0]?.slice(0, 60) || null;
  }

  private async run<I, O>(task: AgentTask<I, O>, userId: string, input: I): Promise<O> {
    const result = await this.runner.run(task, input, {
      userId,
      sources: {
        methodology: (domains) => this.methodology.render(domains),
        state: (slices) => this.stateReader.read(userId, slices),
      },
    });
    return result.output;
  }
}
