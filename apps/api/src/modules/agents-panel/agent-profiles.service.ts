import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, desc, eq, inArray } from 'drizzle-orm';

import {
  AGENT_PROFILE_STARTERS,
  AGENT_PROFILE_TASKS,
  agentProfileKeySchema,
  type AgentProfileKey,
  type AgentProfileUpdate,
} from '@movivo/shared';

import { PublishedAgentProfiles } from '../../core/agents/agent-profile.reader';
import { AgentTaskRegistry } from '../../core/agents/agent-task-registry';
import { BehaviorFlagsReader } from '../../core/behavior-flags/behavior-flags.reader';
import { agentProfiles, evalRuns, type EvalCaseResult } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { AuditService } from '../admin/audit.service';
import { AGENT_TASK_ID } from '../conversation/agent/agent-chat-task';
import { EvaluationService, type EvalRunSummary } from '../evaluation/evaluation.service';
import { meetsPublicationRule } from '../evaluation/publication-rule';
import { profileContradictions } from './profile-contradictions';

type AgentProfileRow = typeof agentProfiles.$inferSelect;

const MAX_TEST_SPEND_BRL = 5;

const failuresOf = (results: readonly EvalCaseResult[]) => results.filter(({ pass }) => !pass);

const OPEN_STATUSES: readonly string[] = ['DRAFT', 'TESTING'];

export function parseAgent(value: string): AgentProfileKey {
  const parsed = agentProfileKeySchema.safeParse(value);
  if (!parsed.success) throw new NotFoundException('Agente desconhecido.');
  return parsed.data;
}

@Injectable()
export class AgentProfilesService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly registry: AgentTaskRegistry,
    private readonly evaluation: EvaluationService,
    private readonly published: PublishedAgentProfiles,
    private readonly audit: AuditService,
    private readonly flags: BehaviorFlagsReader,
  ) {}

  async overview() {
    const rows = await this.db.runAsSystem((tx) =>
      tx.select().from(agentProfiles).orderBy(desc(agentProfiles.version)),
    );
    return agentProfileKeySchema.options.map((agent) => {
      const own = rows.filter((r) => r.agent === agent);
      return {
        agent,
        tasks: [...AGENT_PROFILE_TASKS[agent]],
        published: view(own.find((r) => r.status === 'PUBLISHED')),
        openDraft: view(own.find((r) => OPEN_STATUSES.includes(r.status))),
      };
    });
  }

  async get(id: string): Promise<AgentProfileRow> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx.select().from(agentProfiles).where(eq(agentProfiles.id, id)),
    );
    if (!row) throw new NotFoundException('Versão da ficha não encontrada.');
    return row;
  }

  async openDraft(agent: AgentProfileKey, staffId: string) {
    return this.db.runAsSystem(async (tx) => {
      const rows = await tx
        .select()
        .from(agentProfiles)
        .where(eq(agentProfiles.agent, agent))
        .orderBy(desc(agentProfiles.version));
      const open = rows.find((r) => OPEN_STATUSES.includes(r.status));
      if (open) return open;
      const [created] = await tx
        .insert(agentProfiles)
        .values({
          agent,
          version: (rows[0]?.version ?? 0) + 1,
          content:
            rows.find((r) => r.status === 'PUBLISHED')?.content ?? AGENT_PROFILE_STARTERS[agent],
          changeNote: 'Rascunho',
          createdBy: staffId,
        })
        .returning();
      if (!created) throw new Error('falha ao abrir o rascunho da ficha');
      return created;
    });
  }

  async updateDraft(id: string, update: AgentProfileUpdate) {
    const row = await this.get(id);
    if (!OPEN_STATUSES.includes(row.status)) {
      throw new ConflictException('Só um rascunho aberto pode ser editado.');
    }
    const [saved] = await this.db.runAsSystem((tx) =>
      tx
        .update(agentProfiles)
        .set({
          content: update.content,
          changeNote: update.changeNote,
          status: 'DRAFT',
          evalRunIds: [],
        })
        .where(eq(agentProfiles.id, id))
        .returning(),
    );
    if (!saved) throw new NotFoundException('Versão da ficha não encontrada.');
    return saved;
  }

  async discardDraft(id: string): Promise<void> {
    const row = await this.get(id);
    if (!OPEN_STATUSES.includes(row.status)) {
      throw new ConflictException('Só um rascunho aberto pode ser descartado.');
    }
    await this.db.runAsSystem((tx) =>
      tx.update(agentProfiles).set({ status: 'DISCARDED' }).where(eq(agentProfiles.id, id)),
    );
  }

  async test(id: string, staffId: string) {
    const row = await this.get(id);
    if (!OPEN_STATUSES.includes(row.status)) {
      throw new ConflictException('Só um rascunho aberto pode ser testado.');
    }
    const agent = parseAgent(row.agent);
    const evaluable = new Set(
      this.registry
        .list()
        .filter((t) => t.cases > 0)
        .map((t) => t.id),
    );
    const profileOverride = { agent, version: row.version, content: row.content };
    const evaluations: EvalRunSummary[] = [];
    const { conversationEngine } = await this.flags.current();
    const taskIds = AGENT_PROFILE_TASKS[agent].filter(
      (t) => evaluable.has(t) && (t !== AGENT_TASK_ID || conversationEngine === 'agent'),
    );
    const qualityCases = taskIds
      .flatMap((taskId) => this.registry.get(taskId).cases)
      .filter((evalCase) => !evalCase.safetyCritical).length;
    const approved = () =>
      meetsPublicationRule(
        evaluations.flatMap((evaluation) => evaluation.results),
        qualityCases,
      );
    let spentBrl = 0;
    for (const taskId of taskIds) {
      if (spentBrl >= MAX_TEST_SPEND_BRL) break;
      const summary = await this.evaluation.evaluate(taskId, {
        profileOverride,
        routeOverride: this.evaluation.panelTestRoute(taskId),
        requestedBy: staffId,
      });
      evaluations.push(summary);
      spentBrl += summary.costBrl;
      if (!approved()) break;
    }
    const passed = evaluations.length > 0 && evaluations.length === taskIds.length && approved();
    await this.db.runAsSystem((tx) =>
      tx
        .update(agentProfiles)
        .set({
          status: passed ? 'TESTING' : 'DRAFT',
          evalRunIds: evaluations.map((e) => e.evalRunId),
        })
        .where(eq(agentProfiles.id, id)),
    );
    return {
      passed,
      evaluations: evaluations.map((e) => ({
        taskId: e.taskId,
        passed: e.passed,
        casesPassed: e.casesPassed,
        casesTotal: e.casesTotal,
        costBrl: e.costBrl,
        failures: failuresOf(e.results).map(({ caseId }) => this.failureView(e.taskId, caseId)),
      })),
    };
  }

  private failureView(taskId: string, caseId: string) {
    const evalCase = this.registry.get(taskId).cases.find(({ id }) => id === caseId);
    return { title: evalCase?.title ?? caseId, safetyCritical: evalCase?.safetyCritical ?? true };
  }

  async publish(id: string, staffId: string) {
    const { conversationQuality } = await this.flags.current();
    const saved = await this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select()
        .from(agentProfiles)
        .where(eq(agentProfiles.id, id))
        .for('update');
      if (!row) throw new NotFoundException('Versão da ficha não encontrada.');
      if (row.status !== 'TESTING') {
        throw new ConflictException('A ficha precisa passar nos testes antes de ser publicada.');
      }
      const contradictions = conversationQuality === 'v2' ? profileContradictions(row.content) : [];
      if (contradictions.length > 0) {
        throw new ConflictException(
          `A ficha contradiz a conversa nova: ${contradictions.map((c) => `"${c.excerpt}"`).join('; ')}`,
        );
      }
      await tx
        .update(agentProfiles)
        .set({ status: 'SUPERSEDED' })
        .where(and(eq(agentProfiles.agent, row.agent), eq(agentProfiles.status, 'PUBLISHED')));
      const [published] = await tx
        .update(agentProfiles)
        .set({ status: 'PUBLISHED', publishedBy: staffId, publishedAt: new Date() })
        .where(eq(agentProfiles.id, id))
        .returning();
      if (!published) throw new Error('falha ao publicar a ficha');
      const runs = await tx
        .select({ taskId: evalRuns.taskId, results: evalRuns.results })
        .from(evalRuns)
        .where(inArray(evalRuns.id, row.evalRunIds));
      const acceptedFailures = runs.flatMap(({ taskId, results }) =>
        failuresOf(results).map(({ caseId }) => ({ taskId, caseId })),
      );
      await this.audit.append(tx, {
        actorId: staffId,
        userId: staffId,
        action: 'agent_profile.publish',
        entityType: 'agent_profile',
        entityId: id,
        changes: {
          agent: row.agent,
          version: row.version,
          evalRunIds: row.evalRunIds,
          acceptedFailures,
        },
      });
      return published;
    });
    this.published.invalidate();
    return saved;
  }
}

export function view(row: AgentProfileRow | undefined) {
  return row
    ? {
        id: row.id,
        agent: parseAgent(row.agent),
        version: row.version,
        status: row.status as 'DRAFT' | 'TESTING' | 'PUBLISHED' | 'SUPERSEDED' | 'DISCARDED',
        content: row.content,
        changeNote: row.changeNote,
        evalRunIds: row.evalRunIds,
        publishedAt: row.publishedAt?.toISOString() ?? null,
        createdAt: row.createdAt.toISOString(),
      }
    : null;
}
