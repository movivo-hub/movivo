import { createHash } from 'node:crypto';

import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  researchKnowledgeTopicSchema,
  reviewKnowledgeSuggestionSchema,
  type KnowledgeResearchResponse,
} from '@movivo/shared';
import { and, asc, desc, eq, inArray, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  knowledgeDocuments,
  knowledgeGaps,
  knowledgeSuggestions,
  staff,
} from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { recordKnowledgeGap } from '../../core/knowledge/knowledge-gaps';
import { strictSafeParse } from '../../core/validation/strict-input';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import { AuditService } from '../admin/audit.service';
import { KnowledgeAdminService } from '../admin/knowledge-admin.service';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { PubMedClient, pubMedUrl, type PubMedArticle } from './pubmed.client';
import { articleSummaryTask, researchQueryTask, type ArticleSummaryOutput } from './research-tasks';

export const GAPS_PER_RUN = 3;
export const ARTICLES_PER_GAP = 3;
const SEARCH_POOL = 10;

const NO_CONTEXT: AgentContextSources = {
  methodology: () => Promise.resolve({ text: '', versions: {} }),
  state: () => Promise.resolve({ slices: {}, version: 0 }),
};

export interface ResearchJob {
  gapId?: string;
}

type GapRow = typeof knowledgeGaps.$inferSelect;

export function suggestionMarkdown(
  suggestion: Pick<
    typeof knowledgeSuggestions.$inferSelect,
    'title' | 'authors' | 'journal' | 'year' | 'publicationType' | 'url' | 'summary' | 'keyPoints'
  >,
): string {
  const reference = [
    suggestion.authors,
    suggestion.journal,
    suggestion.year ? String(suggestion.year) : '',
    suggestion.publicationType,
  ]
    .filter(Boolean)
    .join('. ');
  return [
    `# ${suggestion.title}`,
    '',
    `Referência: ${reference}. ${suggestion.url}`,
    '',
    '## Resumo',
    '',
    suggestion.summary,
    '',
    '## Pontos para a prática',
    '',
    ...suggestion.keyPoints.map((point) => `- ${point}`),
    '',
  ].join('\n');
}

@Injectable()
export class KnowledgeResearchService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly pubmed: PubMedClient,
    private readonly queues: QueueManager,
    private readonly knowledge: KnowledgeAdminService,
    private readonly audit: AuditService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(KnowledgeResearchService.name);
  }

  async list(actor: AuthenticatedUser): Promise<KnowledgeResearchResponse> {
    return this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const suggestions = await tx
        .select({
          row: knowledgeSuggestions,
          gap: knowledgeGaps.concern,
          reviewer: staff.name,
        })
        .from(knowledgeSuggestions)
        .leftJoin(knowledgeGaps, eq(knowledgeGaps.id, knowledgeSuggestions.gapId))
        .leftJoin(staff, eq(staff.id, knowledgeSuggestions.reviewedBy))
        .orderBy(
          sql`CASE WHEN ${knowledgeSuggestions.status} = 'PENDING' THEN 0 ELSE 1 END`,
          desc(knowledgeSuggestions.createdAt),
        )
        .limit(100);
      const gaps = await tx
        .select()
        .from(knowledgeGaps)
        .orderBy(asc(knowledgeGaps.status), desc(knowledgeGaps.lastSeenAt))
        .limit(50);
      return {
        data: {
          suggestions: suggestions.map(({ row, gap, reviewer }) => ({
            id: row.id,
            title: row.title,
            authors: row.authors,
            journal: row.journal,
            year: row.year,
            publicationType: row.publicationType,
            url: row.url,
            summary: row.summary,
            keyPoints: row.keyPoints,
            status: row.status as 'PENDING' | 'APPROVED' | 'REJECTED',
            gap,
            reviewer,
            reviewNote: row.reviewNote,
            reviewedAt: row.reviewedAt?.toISOString() ?? null,
            createdAt: row.createdAt.toISOString(),
          })),
          gaps: gaps.map((gap) => ({
            id: gap.id,
            query: gap.query,
            concern: gap.concern,
            domain: gap.domain as 'TRAINING' | 'NUTRITION',
            origin: gap.origin as 'PROTOCOL' | 'STAFF',
            status: gap.status as 'OPEN' | 'RESEARCHED',
            occurrences: gap.occurrences,
            lastSeenAt: gap.lastSeenAt.toISOString(),
            researchedAt: gap.researchedAt?.toISOString() ?? null,
          })),
        },
        meta: {
          generatedAt: new Date().toISOString(),
          timezone: 'America/Sao_Paulo',
          dataQuality: [],
        },
      };
    });
  }

  async requestTopic(actor: AuthenticatedUser, body: unknown): Promise<KnowledgeResearchResponse> {
    const parsed = strictSafeParse(researchKnowledgeTopicSchema, body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: parsed.error.issues });
    }
    const gapId = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const id = await recordKnowledgeGap(tx, {
        query: parsed.data.topic,
        concern: parsed.data.topic,
        domain: parsed.data.domain,
        origin: 'STAFF',
      });
      if (!id) throw new BadRequestException('Descreva o tema com mais detalhes.');
      await tx.update(knowledgeGaps).set({ status: 'OPEN' }).where(eq(knowledgeGaps.id, id));
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action: 'knowledge.research_requested',
        entityType: 'knowledge_gap',
        entityId: id,
        changes: { domain: parsed.data.domain },
      });
      return id;
    });
    await this.queues.enqueue(
      QUEUE.knowledgeResearch,
      'research',
      { gapId } satisfies ResearchJob,
      {
        jobId: `research_${gapId}_${Date.now()}`,
      },
    );
    return this.list(actor);
  }

  async review(actor: AuthenticatedUser, body: unknown): Promise<KnowledgeResearchResponse> {
    const parsed = strictSafeParse(reviewKnowledgeSuggestionSchema, body);
    if (!parsed.success) {
      throw new BadRequestException({ code: 'INVALID_INPUT', issues: parsed.error.issues });
    }
    const input = parsed.data;
    const suggestion = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      const [row] = await tx
        .select()
        .from(knowledgeSuggestions)
        .where(eq(knowledgeSuggestions.id, input.suggestionId));
      if (!row) throw new NotFoundException('Sugestão inexistente.');
      if (row.status !== 'PENDING') throw new ConflictException('Esta sugestão já foi avaliada.');
      return row;
    });

    let documentId: string | null = null;
    if (input.decision === 'APPROVED') {
      const buffer = Buffer.from(suggestionMarkdown(suggestion), 'utf8');
      await this.knowledge.upload(
        actor,
        {
          originalname: `pubmed-${suggestion.externalId}.md`,
          mimetype: 'text/markdown',
          buffer,
        },
        {
          title: suggestion.title.slice(0, 200),
          ...(suggestion.authors.length >= 2 ? { author: suggestion.authors.slice(0, 200) } : {}),
          sourceUrl: suggestion.url,
        },
      );
      const sha256 = createHash('sha256').update(buffer).digest('hex');
      documentId = await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
        const [document] = await tx
          .select({ id: knowledgeDocuments.id })
          .from(knowledgeDocuments)
          .where(eq(knowledgeDocuments.sha256, sha256))
          .limit(1);
        return document?.id ?? null;
      });
    }

    await this.db.runAsUser(actor.userId, actor.role, async (tx) => {
      await tx
        .update(knowledgeSuggestions)
        .set({
          status: input.decision,
          documentId,
          reviewedBy: actor.userId,
          reviewedAt: new Date(),
          reviewNote: input.note ?? null,
        })
        .where(
          and(
            eq(knowledgeSuggestions.id, suggestion.id),
            eq(knowledgeSuggestions.status, 'PENDING'),
          ),
        );
      await this.audit.append(tx, {
        actorId: actor.userId,
        userId: actor.userId,
        action:
          input.decision === 'APPROVED'
            ? 'knowledge.suggestion_approved'
            : 'knowledge.suggestion_rejected',
        entityType: 'knowledge_suggestion',
        entityId: suggestion.id,
        changes: { externalId: suggestion.externalId, documentId },
      });
    });
    return this.list(actor);
  }

  async research(job: ResearchJob = {}, now: Date = new Date()): Promise<{ suggestions: number }> {
    const gaps = await this.db.runAsSystem((tx) =>
      tx
        .select()
        .from(knowledgeGaps)
        .where(job.gapId ? eq(knowledgeGaps.id, job.gapId) : eq(knowledgeGaps.status, 'OPEN'))
        .orderBy(desc(knowledgeGaps.occurrences), desc(knowledgeGaps.lastSeenAt))
        .limit(GAPS_PER_RUN),
    );
    let suggestions = 0;
    for (const gap of gaps) {
      try {
        suggestions += await this.researchGap(gap, now);
      } catch (error) {
        if (!(error instanceof AgentTaskError)) throw error;
        this.logger.warn(
          { event: 'knowledge_research_skipped', gapId: gap.id, taskId: error.taskId },
          'pesquisa sem resposta válida do agente; tema segue aberto',
        );
      }
    }
    this.logger.info(
      { event: 'knowledge_research', gaps: gaps.length, suggestions },
      'pesquisa de evidências concluída',
    );
    return { suggestions };
  }

  private async researchGap(gap: GapRow, now: Date): Promise<number> {
    const { term } = (
      await this.runner.run(
        researchQueryTask,
        { query: gap.query, concern: gap.concern, domain: gap.domain as 'TRAINING' | 'NUTRITION' },
        { userId: null, sources: NO_CONTEXT },
      )
    ).output;
    const found = await this.pubmed.search(term, SEARCH_POOL, now);
    const known = found.length
      ? await this.db.runAsSystem((tx) =>
          tx
            .select({ externalId: knowledgeSuggestions.externalId })
            .from(knowledgeSuggestions)
            .where(
              and(
                eq(knowledgeSuggestions.source, 'PUBMED'),
                inArray(knowledgeSuggestions.externalId, found),
              ),
            ),
        )
      : [];
    const seen = new Set(known.map((row) => row.externalId));
    const articles = await this.pubmed.fetchArticles(
      found.filter((pmid) => !seen.has(pmid)).slice(0, ARTICLES_PER_GAP),
    );
    let saved = 0;
    for (const article of articles) {
      const summary = await this.summarize(gap, article);
      if (!summary?.relevant) continue;
      await this.db.runAsSystem((tx) =>
        tx
          .insert(knowledgeSuggestions)
          .values({
            gapId: gap.id,
            externalId: article.pmid,
            title: summary.title,
            authors: article.authors,
            journal: article.journal,
            year: article.year,
            publicationType: article.publicationType,
            url: pubMedUrl(article.pmid),
            summary: summary.summary,
            keyPoints: summary.keyPoints,
          })
          .onConflictDoNothing(),
      );
      saved += 1;
    }
    await this.db.runAsSystem((tx) =>
      tx
        .update(knowledgeGaps)
        .set({ status: 'RESEARCHED', researchedAt: now })
        .where(eq(knowledgeGaps.id, gap.id)),
    );
    return saved;
  }

  private async summarize(
    gap: GapRow,
    article: PubMedArticle,
  ): Promise<ArticleSummaryOutput | null> {
    try {
      return (
        await this.runner.run(
          articleSummaryTask,
          {
            concern: gap.concern,
            query: gap.query,
            title: article.title,
            abstract: article.abstract,
            publicationType: article.publicationType,
            year: article.year,
          },
          { userId: null, sources: NO_CONTEXT },
        )
      ).output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      return null;
    }
  }
}
