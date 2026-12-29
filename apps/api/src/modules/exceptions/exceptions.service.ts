import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, asc, desc, eq, gt, inArray, isNotNull, lte, ne, notInArray } from 'drizzle-orm';

import {
  ACTION_DOMAIN,
  canActOnCase,
  canCloseSafety,
  type CoachingAction,
  domainsForCouncil,
  type Council,
  type EditProtocolRequest,
  EVENT_TEXT_MAX_CHARS,
  type ExceptionDomain,
  type ExceptionScope,
  type ExceptionsSummary,
  type ManualProtocolRequest,
  type ManualProtocolResponse,
  type ModalityProtocolRequest,
  type ProtocolRegenerationResponse,
  QUEUE_EXCEPTION_KINDS,
  type SafetyScope,
  type SafetySignalKind,
} from '@movivo/shared';

import type { StateSlice } from '../../core/agents/agent-task';
import { HealthCipherService } from '../../core/database/health-cipher.service';
import {
  coachingDecisions,
  coachingProposals,
  conversations,
  decisionExecutions,
  exceptionCases,
  planSessions,
  nutritionPlans,
  safetyEvents,
  staff,
  trainingPlans,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { AuditService } from '../admin/audit.service';
import type { AuthenticatedUser } from '../auth/jwt.strategy';
import type { CommandResult } from '../coaching/decision/decision-executor.service';
import { DecisionPipeline } from '../coaching/decision/decision-pipeline.service';
import { AnamnesisService } from '../anamnesis/anamnesis.service';
import { ConversationStore } from '../conversation/conversation-store';
import { DomainCommands } from '../conversation/domain-commands.service';
import * as msg from '../conversation/messages';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import type { WhatsappOutboundJob } from '../jobs/whatsapp-outbound.contract';
import { examFileOf, examViewOf } from '../medical/medical-exam.service';
import { signatureHashOf } from '../planning/plan-signature';
import { modalitiesLabel, uniqueModalities } from '../planning/manual-protocol';
import {
  PlanGenerationService,
  PlanningBlocked,
  todayIn,
} from '../planning/plan-generation.service';
import {
  isPublishPlanAction,
  protocolKindOf,
  ProtocolReviewService,
} from '../planning/protocol-review.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { TrainingLinkService } from '../training/training-link.service';
import { proposalIdsOf, withListContext } from './exception-list';
import { openCaseCounts, summaryOf } from './exception-summary';
import { ProposalRunner } from './proposal-runner.service';
import { ReviewHoldService } from './review-hold.service';

const PRIORITY_RANK = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 } as const;
export const REGENERATION_NOTE = 'Regeneração completa do protocolo pedida pelo profissional.';

function wasRegenerated(row: { status: string; resolution: Record<string, unknown> | null }) {
  return row.status === 'RESOLVED' && row.resolution?.outcome === 'REGENERATION_REQUESTED';
}
const STATE_SLICES: readonly StateSlice[] = [
  'identity',
  'goals',
  'training',
  'nutrition',
  'adherence',
  'preferences',
  'restrictions',
  'recentDecisions',
];

export interface Actor {
  staffId: string;
  role: 'PROFESSIONAL' | 'ADMIN';
  council: Council | null;
  councilActive: boolean;
  registeredCouncil: Council | null;
}

const CASE_CONVERSATION_BEFORE = 20;
const CASE_CONVERSATION_AFTER = 10;

export interface CaseConversationMessage {
  id: string;
  direction: string;
  origin: string | null;
  content: string;
  createdAt: string;
  afterCase: boolean;
}

function isSwapCase(action: CoachingAction | undefined, subject: Record<string, string>): boolean {
  return action?.type === 'SUBSTITUTE_EXERCISE' || subject.source === 'SWAP_GAP';
}

@Injectable()
export class ExceptionsService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly state: StudentStateReader,
    private readonly runner: ProposalRunner,
    private readonly pipeline: DecisionPipeline,
    private readonly events: DomainEventRecorder,
    private readonly outbox: OutboxRelay,
    private readonly audit: AuditService,
    private readonly queues: QueueManager,
    private readonly store: ConversationStore,
    private readonly protocols: ProtocolReviewService,
    private readonly cipher: HealthCipherService,
    private readonly hold: ReviewHoldService,
    private readonly anamnesis: AnamnesisService,
    private readonly commands: DomainCommands,
    private readonly links: TrainingLinkService,
    private readonly generation: PlanGenerationService,
  ) {}

  async actorOf(user: AuthenticatedUser): Promise<Actor> {
    if (user.role !== 'PROFESSIONAL' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Sem acesso à fila de exceções.');
    }
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ council: staff.council, active: staff.councilActive })
        .from(staff)
        .where(eq(staff.id, user.userId)),
    );
    return {
      staffId: user.userId,
      role: user.role,
      council:
        user.role === 'PROFESSIONAL' ? ((row?.council as Council | undefined) ?? 'CREF') : null,
      councilActive: user.role === 'PROFESSIONAL' ? (row?.active ?? false) : false,
      registeredCouncil: row?.active ? ((row.council as Council | undefined) ?? null) : null,
    };
  }

  private domainsOf(actor: Actor): readonly ExceptionDomain[] | null {
    return actor.council ? domainsForCouncil(actor.council) : null;
  }

  private canAct(actor: Actor, domain: ExceptionDomain): boolean {
    return canActOnCase(actor, domain);
  }

  async list(
    user: AuthenticatedUser,
    filter: { status?: 'OPEN' | 'IN_REVIEW' | 'RESOLVED'; scope?: ExceptionScope },
  ) {
    const actor = await this.actorOf(user);
    const domains = this.domainsOf(actor);
    const rows = await this.db.runAsSystem(async (tx) => {
      const cases = await tx
        .select({
          id: exceptionCases.id,
          kind: exceptionCases.kind,
          priority: exceptionCases.priority,
          status: exceptionCases.status,
          domain: exceptionCases.domain,
          summary: exceptionCases.summary,
          createdAt: exceptionCases.createdAt,
          assignedStaffId: exceptionCases.assignedStaffId,
          reviewUrgency: exceptionCases.reviewUrgency,
          autoReleaseAt: exceptionCases.autoReleaseAt,
          studentId: exceptionCases.userId,
          studentName: users.name,
          subject: exceptionCases.subject,
        })
        .from(exceptionCases)
        .innerJoin(users, eq(users.id, exceptionCases.userId))
        .where(
          and(
            filter.status
              ? eq(exceptionCases.status, filter.status)
              : ne(exceptionCases.status, 'RESOLVED'),
            domains ? inArray(exceptionCases.domain, [...domains]) : undefined,
            filter.scope === 'QUEUE'
              ? inArray(exceptionCases.kind, [...QUEUE_EXCEPTION_KINDS])
              : filter.scope === 'ALERTS'
                ? notInArray(exceptionCases.kind, [...QUEUE_EXCEPTION_KINDS])
                : undefined,
          ),
        )
        .orderBy(asc(exceptionCases.createdAt))
        .limit(200);
      const proposalIds = proposalIdsOf(cases);
      const proposals = proposalIds.length
        ? await tx
            .select({ id: coachingProposals.id, actionType: coachingProposals.actionType })
            .from(coachingProposals)
            .where(inArray(coachingProposals.id, proposalIds))
        : [];
      return withListContext(cases, new Map(proposals.map((p) => [p.id, p.actionType])));
    });
    return rows
      .map((row) => ({ ...row, canResolve: this.canAct(actor, row.domain as ExceptionDomain) }))
      .sort(
        (a, b) =>
          (PRIORITY_RANK[a.priority as keyof typeof PRIORITY_RANK] ?? 9) -
            (PRIORITY_RANK[b.priority as keyof typeof PRIORITY_RANK] ?? 9) ||
          a.createdAt.getTime() - b.createdAt.getTime(),
      );
  }

  async summary(user: AuthenticatedUser): Promise<ExceptionsSummary> {
    const actor = await this.actorOf(user);
    return this.db.runAsSystem(async (tx) => {
      const [me] = await tx
        .select({ readAt: staff.notificationsReadAt })
        .from(staff)
        .where(eq(staff.id, actor.staffId));
      const readAt = me?.readAt ?? null;
      return summaryOf(await openCaseCounts(tx, this.domainsOf(actor), readAt), readAt);
    });
  }

  async markNotificationsRead(user: AuthenticatedUser, now: Date = new Date()) {
    const actor = await this.actorOf(user);
    await this.db.runAsSystem((tx) =>
      tx.update(staff).set({ notificationsReadAt: now }).where(eq(staff.id, actor.staffId)),
    );
    return this.summary(user);
  }

  private async load(user: AuthenticatedUser, id: string) {
    const actor = await this.actorOf(user);
    const [row] = await this.db.runAsSystem((tx) =>
      tx.select().from(exceptionCases).where(eq(exceptionCases.id, id)),
    );
    if (!row) throw new NotFoundException('Caso não encontrado.');
    const domains = this.domainsOf(actor);
    if (domains && !domains.includes(row.domain as ExceptionDomain)) {
      throw new NotFoundException('Caso não encontrado.');
    }
    return { actor, row };
  }

  async detail(user: AuthenticatedUser, id: string, now: Date = new Date()) {
    const { actor, row } = await this.load(user, id);
    const proposalId = row.subject.proposalId;
    const decisionId = row.subject.decisionId;
    const safetyEventId = row.subject.safetyEventId;
    const examId = row.subject.examId;
    const { proposal, decision, safety, student, exam } = await this.db.runAsSystem(async (tx) => ({
      exam: examId ? await examViewOf(tx, this.cipher, examId) : null,
      proposal: proposalId
        ? ((
            await tx.select().from(coachingProposals).where(eq(coachingProposals.id, proposalId))
          )[0] ?? null)
        : null,
      decision: decisionId
        ? ((
            await tx.select().from(coachingDecisions).where(eq(coachingDecisions.id, decisionId))
          )[0] ?? null)
        : null,
      safety: safetyEventId
        ? ((await tx.select().from(safetyEvents).where(eq(safetyEvents.id, safetyEventId)))[0] ??
          null)
        : null,
      student: (
        await tx
          .select({ id: users.id, name: users.name, timezone: users.timezone })
          .from(users)
          .where(eq(users.id, row.userId))
      )[0],
    }));
    const stateRead = await this.state.read(row.userId, STATE_SLICES, now);
    const canResolveSafetyEvent =
      safety !== null &&
      canCloseSafety(actor, safety.kind as SafetySignalKind, safety.scope as SafetyScope);
    const swap = isSwapCase(proposal?.action, row.subject);
    return {
      case: { ...row, canResolve: this.canAct(actor, row.domain as ExceptionDomain) },
      student: student ?? null,
      proposal,
      decision,
      safety: safety ? { ...safety, canResolve: canResolveSafetyEvent } : null,
      state: stateRead.slices,
      exam,
      exerciseNames: this.exerciseNamesOf(proposal?.action, row.subject),
      ...(swap
        ? {
            swapContext: await this.swapContextOf(proposal?.action, row),
            conversation: await this.caseConversationOf(actor.staffId, row),
          }
        : {}),
    };
  }

  private async caseConversationOf(
    staffId: string,
    row: { id: string; userId: string; createdAt: Date },
  ) {
    const columns = {
      id: conversations.id,
      direction: conversations.direction,
      origin: conversations.origin,
      messageType: conversations.messageType,
      content: conversations.content,
      createdAt: conversations.createdAt,
    };
    const visible = and(
      eq(conversations.userId, row.userId),
      eq(conversations.hiddenInPanel, false),
    );
    const { before, after } = await this.db.runAsSystem(async (tx) => {
      const loaded = {
        before: await tx
          .select(columns)
          .from(conversations)
          .where(and(visible, lte(conversations.createdAt, row.createdAt)))
          .orderBy(desc(conversations.createdAt), desc(conversations.id))
          .limit(CASE_CONVERSATION_BEFORE),
        after: await tx
          .select(columns)
          .from(conversations)
          .where(and(visible, gt(conversations.createdAt, row.createdAt)))
          .orderBy(asc(conversations.createdAt), asc(conversations.id))
          .limit(CASE_CONVERSATION_AFTER),
      };
      await this.audit.append(tx, {
        actorId: staffId,
        userId: row.userId,
        action: 'HEALTH_DATA_VIEWED',
        entityType: 'student_conversation',
        entityId: row.userId,
        changes: { purpose: 'swap_review', exceptionCaseId: row.id },
      });
      return loaded;
    });
    const decrypt = async (
      message: (typeof before)[number],
      afterCase: boolean,
    ): Promise<CaseConversationMessage> => ({
      id: message.id,
      direction: message.direction,
      origin: message.origin ?? null,
      content: await this.cipher
        .decryptText(message.content)
        .catch(() => '[mensagem indisponível]'),
      createdAt: message.createdAt.toISOString(),
      afterCase,
    });
    return {
      caseAt: row.createdAt.toISOString(),
      messages: [
        ...(await Promise.all([...before].reverse().map((m) => decrypt(m, false)))),
        ...(await Promise.all(after.map((m) => decrypt(m, true)))),
      ],
    };
  }

  private async swapContextOf(
    action: CoachingAction | undefined,
    row: { userId: string; subject: Record<string, string> },
  ) {
    const sessionKey =
      action?.type === 'SUBSTITUTE_EXERCISE' ? action.planSessionKey : row.subject.planSessionKey;
    const [session] = sessionKey
      ? await this.db.runAsSystem((tx) =>
          tx
            .select({ title: planSessions.title })
            .from(planSessions)
            .innerJoin(trainingPlans, eq(trainingPlans.id, planSessions.planId))
            .where(
              and(
                eq(planSessions.key, sessionKey),
                eq(trainingPlans.userId, row.userId),
                eq(trainingPlans.status, 'ACTIVE'),
              ),
            )
            .limit(1),
        )
      : [];
    return {
      sessionTitle: session?.title ?? null,
      reason: (action?.type === 'SUBSTITUTE_EXERCISE' ? action.reason : row.subject.reason) ?? null,
      scope: action?.type === 'SUBSTITUTE_EXERCISE' ? action.scope : null,
    };
  }

  private exerciseNamesOf(
    action: CoachingAction | undefined,
    subject: Record<string, string>,
  ): Record<string, string> | null {
    const ids: string[] = [];
    if (action?.type === 'SUBSTITUTE_EXERCISE')
      ids.push(action.fromExerciseId, action.toExerciseId);
    if (subject.fromExerciseId) ids.push(subject.fromExerciseId);
    return ids.length > 0 ? this.protocols.exerciseNames(ids) : null;
  }

  async examFile(user: AuthenticatedUser, id: string) {
    const { actor, row } = await this.load(user, id);
    const examId = row.subject.examId;
    if (!examId) throw new NotFoundException('Este caso não tem exame.');
    const file = await this.db.runAsSystem(async (tx) => {
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.exam_file_viewed',
        entityType: 'exception_case',
        entityId: id,
        changes: { examId },
      });
      return examFileOf(tx, this.cipher, examId);
    });
    if (!file) throw new NotFoundException('Exame não encontrado.');
    return file;
  }

  async claim(user: AuthenticatedUser, id: string) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    if (row.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');
    await this.db.runAsSystem(async (tx) => {
      await tx
        .update(exceptionCases)
        .set({ assignedStaffId: actor.staffId, status: 'IN_REVIEW' })
        .where(eq(exceptionCases.id, id));
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.claim',
        entityType: 'exception_case',
        entityId: id,
        changes: { domain: row.domain },
      });
    });
    return { id, status: 'IN_REVIEW' as const };
  }

  async approve(
    user: AuthenticatedUser,
    id: string,
    note: string | undefined,
    now: Date = new Date(),
  ) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    if (!row.subject.proposalId) {
      throw new BadRequestException('Este caso não tem proposta para aprovar.');
    }
    if (row.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');

    const result = await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      return this.applyApproval(tx, locked, { by: 'STAFF', actor, note }, now);
    });
    await this.outbox.flushSoon();
    await this.notifyAfterRelease(row.userId, id, result);
    return { id, status: 'RESOLVED' as const, command: result.executed.command };
  }

  async setReviewHold(user: AuthenticatedUser, id: string, active: boolean) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    const target = { userId: row.userId, exceptionCaseId: id };
    if (row.reviewUrgency !== 'OPTIONAL' || row.status === 'RESOLVED') {
      return { held: false, released: false };
    }
    if (active) {
      await this.hold.hold(target);
      return { held: true, released: false };
    }
    return { held: false, released: await this.hold.release(target) };
  }

  async autoRelease(
    id: string,
    now: Date = new Date(),
  ): Promise<{ released: boolean; userId: string | null }> {
    const outcome = await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (
        !locked ||
        locked.status === 'RESOLVED' ||
        locked.kind !== 'PROTOCOL_REVIEW' ||
        locked.reviewUrgency !== 'OPTIONAL'
      ) {
        return { released: false, userId: locked?.userId ?? null, applied: null };
      }
      const [proposal] = locked.subject.proposalId
        ? await tx
            .select()
            .from(coachingProposals)
            .where(eq(coachingProposals.id, locked.subject.proposalId))
        : [];
      if (proposal?.status !== 'PENDING') {
        return { released: false, userId: locked.userId, applied: null };
      }
      if (await this.replacedByNewer(tx, proposal)) {
        await this.supersede(tx, locked, proposal, now);
        return { released: false, userId: locked.userId, applied: null };
      }
      const applied = await this.applyApproval(tx, locked, { by: 'AUTO_RELEASE' }, now);
      return { released: true, userId: locked.userId, applied };
    });
    if (outcome.released) {
      await this.outbox.flushSoon();
      if (outcome.applied) await this.notifyAfterRelease(outcome.userId, id, outcome.applied);
    }
    return { released: outcome.released, userId: outcome.userId };
  }

  private async replacedByNewer(
    tx: TenantTransaction,
    proposal: typeof coachingProposals.$inferSelect,
  ): Promise<boolean> {
    if (!isPublishPlanAction(proposal.action)) return false;
    const [newer] = await tx
      .select({ id: coachingProposals.id })
      .from(coachingProposals)
      .where(
        and(
          ne(coachingProposals.id, proposal.id),
          eq(coachingProposals.userId, proposal.userId),
          eq(coachingProposals.actionType, proposal.actionType),
          inArray(coachingProposals.status, ['PENDING', 'ACCEPTED']),
          isNotNull(coachingProposals.modelRunId),
          gt(coachingProposals.createdAt, proposal.createdAt),
        ),
      )
      .limit(1);
    return newer !== undefined;
  }

  private async supersede(
    tx: TenantTransaction,
    row: typeof exceptionCases.$inferSelect,
    proposal: typeof coachingProposals.$inferSelect,
    now: Date,
  ): Promise<void> {
    if (!isPublishPlanAction(proposal.action)) return;
    const plans = proposal.action.type === 'PUBLISH_TRAINING_PLAN' ? trainingPlans : nutritionPlans;
    await tx
      .update(plans)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(
          eq(plans.id, proposal.action.planId),
          eq(plans.userId, row.userId),
          eq(plans.status, 'DRAFT'),
        ),
      );
    await tx
      .update(coachingProposals)
      .set({ status: 'SUPERSEDED' })
      .where(eq(coachingProposals.id, proposal.id));
    await tx
      .update(exceptionCases)
      .set({
        status: 'RESOLVED',
        resolvedAt: now,
        resolution: { outcome: 'SUPERSEDED', note: 'Substituído por um protocolo mais novo.' },
      })
      .where(eq(exceptionCases.id, row.id));
    await this.recordResolved(tx, row.userId, row.id, row.kind, 'SUPERSEDED');
  }

  private async applyApproval(
    tx: TenantTransaction,
    row: typeof exceptionCases.$inferSelect,
    approval: { by: 'STAFF'; actor: Actor; note?: string } | { by: 'AUTO_RELEASE' },
    now: Date,
  ) {
    const proposalId = row.subject.proposalId;
    if (!proposalId) throw new BadRequestException('Este caso não tem proposta para aprovar.');
    const [proposal] = await tx
      .select()
      .from(coachingProposals)
      .where(eq(coachingProposals.id, proposalId));
    if (!proposal) throw new NotFoundException('Proposta não encontrada.');
    if (proposal.status !== 'PENDING') {
      throw new ConflictException('A proposta não está mais pendente.');
    }
    const [timezone] = await tx
      .select({ tz: users.timezone })
      .from(users)
      .where(eq(users.id, row.userId));
    const staff = approval.by === 'STAFF';
    const [decision] = await tx
      .insert(coachingDecisions)
      .values({
        userId: row.userId,
        proposalId,
        verdict: 'EXECUTE',
        reasons: staff
          ? [
              `Aprovado por profissional (${approval.actor.council ?? 'ADMIN'}).${approval.note ? ` ${approval.note}` : ''}`,
            ]
          : ['Liberado automaticamente: a janela de revisão opcional terminou sem ação da equipe.'],
        decidedBy: staff ? 'STAFF' : 'AUTO_RELEASE',
        staffId: staff ? approval.actor.staffId : null,
      })
      .returning({ id: coachingDecisions.id });
    if (!decision) throw new Error('falha ao gravar a decisão do caso');
    await tx
      .update(coachingProposals)
      .set({ status: 'ACCEPTED' })
      .where(eq(coachingProposals.id, proposalId));
    await this.events.record(tx, {
      userId: row.userId,
      type: 'DecisionMade',
      payload: { decisionId: decision.id, proposalId, verdict: 'EXECUTE' },
    });
    const executed = await this.runner.run(
      tx,
      row.userId,
      proposal.action,
      decision.id,
      todayIn(timezone?.tz ?? null, now),
    );
    await this.pipeline.recordExecution(tx, {
      userId: row.userId,
      decisionId: decision.id,
      command: executed.command,
      status: 'SUCCEEDED',
      result: executed.result,
    });
    await tx
      .update(exceptionCases)
      .set({
        status: 'RESOLVED',
        resolvedAt: now,
        assignedStaffId: staff ? approval.actor.staffId : row.assignedStaffId,
        resolution: staff
          ? { outcome: 'APPROVED', note: approval.note ?? null, decisionId: decision.id }
          : { outcome: 'AUTO_RELEASED', note: null, decisionId: decision.id },
      })
      .where(eq(exceptionCases.id, row.id));
    await this.recordResolved(
      tx,
      row.userId,
      row.id,
      row.kind,
      staff ? 'APPROVED' : 'AUTO_RELEASED',
    );
    if (staff) {
      await this.signReleasedPlan(tx, proposal.action, executed, approval.actor.staffId, now);
      if (proposal.action.type === 'PUBLISH_TRAINING_PLAN') {
        await this.releaseParqSignal(tx, row.userId, approval.actor.staffId, now);
      }
      await this.audit.append(tx, {
        actorId: approval.actor.staffId,
        userId: row.userId,
        action: 'exception.approve',
        entityType: 'exception_case',
        entityId: row.id,
        changes: { proposalId, decisionId: decision.id, command: executed.command },
      });
    }
    return { executed, action: proposal.action };
  }

  private async signReleasedPlan(
    tx: TenantTransaction,
    action: CoachingAction,
    executed: CommandResult,
    staffId: string,
    now: Date,
  ): Promise<void> {
    if (action.type === 'PUBLISH_TRAINING_PLAN') {
      return this.signPlan(tx, 'TRAINING', action.planId, staffId, now);
    }
    if (action.type === 'PUBLISH_NUTRITION_PLAN') {
      return this.signPlan(tx, 'NUTRITION', action.planId, staffId, now);
    }
    const planId = executed.result.planId;
    if (typeof planId !== 'string') return;
    const domain = ACTION_DOMAIN[action.type];
    if (domain === 'TRAINING' || domain === 'NUTRITION') {
      await this.signPlan(tx, domain, planId, staffId, now);
    }
  }

  private async signPlan(
    tx: TenantTransaction,
    kind: 'TRAINING' | 'NUTRITION',
    planId: string,
    staffId: string,
    now: Date,
  ): Promise<void> {
    const table = kind === 'TRAINING' ? trainingPlans : nutritionPlans;
    const [plan] = await tx
      .select({ structure: table.structure })
      .from(table)
      .where(eq(table.id, planId));
    if (!plan) return;
    await tx
      .update(table)
      .set({ signedBy: staffId, signedAt: now, signatureHash: signatureHashOf(plan.structure) })
      .where(eq(table.id, planId));
  }

  private async releaseParqSignal(
    tx: TenantTransaction,
    userId: string,
    staffId: string,
    now: Date,
  ): Promise<void> {
    await tx
      .update(safetyEvents)
      .set({
        status: 'RESOLVED',
        resolvedBy: staffId,
        resolvedAt: now,
        resolutionNote: 'PAR-Q revisado junto com o protocolo, liberado pelo profissional.',
      })
      .where(
        and(
          eq(safetyEvents.userId, userId),
          eq(safetyEvents.kind, 'PARQ_POSITIVE'),
          eq(safetyEvents.status, 'ACTIVE'),
        ),
      );
  }

  private async notifyAfterRelease(
    userId: string,
    exceptionId: string,
    approval: { executed: CommandResult; action: CoachingAction },
  ): Promise<void> {
    const { executed, action } = approval;
    const result = executed.result;
    if (action.type === 'SUBSTITUTE_EXERCISE' && action.scope === 'PLAN') {
      if (result.applied !== true) return;
      const text = msg.swapReleasedMessage(
        String(result.fromName ?? 'o exercício'),
        String(result.toName ?? 'o novo exercício'),
        await this.links.shortUrl(userId),
      );
      await this.sendToStudent(userId, text, exceptionId);
      return;
    }
    if (typeof result.text === 'string') await this.sendToStudent(userId, result.text, exceptionId);
  }

  async reject(user: AuthenticatedUser, id: string, note: string, now: Date = new Date()) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    const proposalId = row.subject.proposalId;
    if (!proposalId) throw new BadRequestException('Este caso não tem proposta para recusar.');
    const [rejected] = await this.db.runAsSystem((tx) =>
      tx
        .select({ action: coachingProposals.action })
        .from(coachingProposals)
        .where(eq(coachingProposals.id, proposalId)),
    );
    await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      await tx
        .update(coachingProposals)
        .set({ status: 'REJECTED' })
        .where(and(eq(coachingProposals.id, proposalId), eq(coachingProposals.status, 'PENDING')));
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: now,
          assignedStaffId: actor.staffId,
          resolution: { outcome: 'REJECTED', note },
        })
        .where(eq(exceptionCases.id, id));
      await this.recordResolved(tx, row.userId, id, row.kind, 'REJECTED');
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.reject',
        entityType: 'exception_case',
        entityId: id,
        changes: { proposalId },
      });
    });
    await this.outbox.flushSoon();
    if (rejected?.action.type === 'SUBSTITUTE_EXERCISE' && rejected.action.scope === 'PLAN') {
      await this.sendToStudent(row.userId, msg.SWAP_REJECTED_MESSAGE, id);
    }
    return { id, status: 'RESOLVED' as const };
  }

  async resolve(user: AuthenticatedUser, id: string, note: string, now: Date = new Date()) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    const safetyEventId = row.subject.safetyEventId;
    await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select()
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      if (safetyEventId) {
        const [event] = await tx
          .select()
          .from(safetyEvents)
          .where(eq(safetyEvents.id, safetyEventId));
        if (
          event &&
          event.status === 'ACTIVE' &&
          !canCloseSafety(actor, event.kind as SafetySignalKind, event.scope as SafetyScope)
        ) {
          throw new ForbiddenException(
            'Este sinal de segurança só pode ser encerrado pelo profissional do domínio dele (sinal clínico: médico com CRM ativo).',
          );
        }
        if (event && event.status === 'ACTIVE') {
          await tx
            .update(safetyEvents)
            .set({
              status: 'RESOLVED',
              resolvedBy: actor.staffId,
              resolutionNote: note,
              resolvedAt: now,
            })
            .where(eq(safetyEvents.id, safetyEventId));
        }
      }
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: now,
          assignedStaffId: actor.staffId,
          resolution: { outcome: 'RESOLVED', note },
        })
        .where(eq(exceptionCases.id, id));
      await this.recordResolved(tx, row.userId, id, row.kind, 'RESOLVED');
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.resolve',
        entityType: 'exception_case',
        entityId: id,
        changes: { kind: row.kind, safetyEventId: safetyEventId ?? null },
      });
    });
    await this.outbox.flushSoon();
    return { id, status: 'RESOLVED' as const };
  }

  async protocol(user: AuthenticatedUser, id: string, now: Date = new Date()) {
    const { actor, row } = await this.load(user, id);
    const { action, pending } = await this.publishProposalOf(row);
    const canEdit =
      pending && row.status !== 'RESOLVED' && this.canAct(actor, row.domain as ExceptionDomain);
    return this.protocols.view(row.userId, action, canEdit, now);
  }

  async editProtocol(
    user: AuthenticatedUser,
    id: string,
    request: EditProtocolRequest,
    now: Date = new Date(),
  ) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    if (row.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');
    const { action, pending } = await this.publishProposalOf(row);
    if (!pending) throw new ConflictException('A proposta não está mais pendente.');
    const edited = await this.protocols.validate(row.userId, action, request, now);
    await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select({ status: exceptionCases.status })
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      await this.protocols.replaceDraft(tx, row.userId, action, edited);
      await tx
        .update(exceptionCases)
        .set({ status: 'IN_REVIEW', assignedStaffId: actor.staffId })
        .where(eq(exceptionCases.id, id));
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.protocol_edit',
        entityType: 'exception_case',
        entityId: id,
        changes: {
          planId: action.planId,
          kind: edited.kind,
          ...(edited.advisories ? { advisories: edited.advisories } : {}),
        },
      });
    });
    return this.protocols.view(row.userId, action, true, now);
  }

  async requestAdjustment(
    user: AuthenticatedUser,
    id: string,
    instruction: string,
    now: Date = new Date(),
  ) {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    const { action, pending } = await this.publishProposalOf(row);
    if (!pending) throw new ConflictException('A proposta não está mais pendente.');
    await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select({ status: exceptionCases.status })
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      await tx
        .update(coachingProposals)
        .set({ status: 'REJECTED' })
        .where(
          and(
            eq(coachingProposals.id, row.subject.proposalId as string),
            eq(coachingProposals.status, 'PENDING'),
          ),
        );
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: now,
          assignedStaffId: actor.staffId,
          resolution: { outcome: 'ADJUSTMENT_REQUESTED', note: instruction },
        })
        .where(eq(exceptionCases.id, id));
      await this.recordResolved(tx, row.userId, id, row.kind, 'ADJUSTMENT_REQUESTED');
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.protocol_adjust',
        entityType: 'exception_case',
        entityId: id,
        changes: { planId: action.planId, proposalId: row.subject.proposalId ?? null },
      });
    });
    await this.outbox.flushSoon();
    return { id, status: 'RESOLVED' as const, outcome: 'ADJUSTMENT_REQUESTED' as const };
  }

  async regenerateProtocol(
    user: AuthenticatedUser,
    id: string,
    now: Date = new Date(),
  ): Promise<ProtocolRegenerationResponse> {
    const { actor, row } = await this.load(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    const done: ProtocolRegenerationResponse = {
      id,
      status: 'RESOLVED',
      outcome: 'REGENERATION_REQUESTED',
    };
    if (wasRegenerated(row)) return done;
    const { action, proposalId } = await this.regenerableProposalOf(row);
    if (row.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');
    const kind = protocolKindOf(action);
    const replayed = await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select({ status: exceptionCases.status, resolution: exceptionCases.resolution })
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (locked && wasRegenerated(locked)) return true;
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      const rejected = await tx
        .update(coachingProposals)
        .set({ status: 'REJECTED' })
        .where(and(eq(coachingProposals.id, proposalId), eq(coachingProposals.status, 'PENDING')))
        .returning({ id: coachingProposals.id });
      if (rejected.length === 0) throw new ConflictException('A proposta não está mais pendente.');
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: now,
          assignedStaffId: actor.staffId,
          resolution: { outcome: 'REGENERATION_REQUESTED', note: REGENERATION_NOTE },
        })
        .where(eq(exceptionCases.id, id));
      await this.recordResolved(tx, row.userId, id, row.kind, 'REGENERATION_REQUESTED');
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.protocol_regenerate',
        entityType: 'exception_case',
        entityId: id,
        changes: { planId: action.planId, proposalId, kind, reason: 'FULL_REGENERATION' },
      });
      return false;
    });
    if (!replayed) await this.outbox.flushSoon();
    return done;
  }

  private async regenerableProposalOf(row: { kind: string; subject: Record<string, string> }) {
    if (row.kind === 'DECISION_FAILURE') {
      throw new UnprocessableEntityException(
        'Geração que falhou não tem protocolo para regerar: encerre o caso (resolve) e os agentes refazem.',
      );
    }
    const proposalId = row.subject.proposalId;
    const [proposal] =
      row.kind === 'PROTOCOL_REVIEW' && proposalId
        ? await this.db.runAsSystem((tx) =>
            tx
              .select({ action: coachingProposals.action })
              .from(coachingProposals)
              .where(eq(coachingProposals.id, proposalId)),
          )
        : [];
    if (!proposalId || !proposal || !isPublishPlanAction(proposal.action)) {
      throw new UnprocessableEntityException(
        'Só o protocolo de treino ou alimentar em revisão pode ser regerado do zero.',
      );
    }
    return { action: proposal.action, proposalId };
  }

  private async swapGapCase(user: AuthenticatedUser, id: string) {
    const { actor, row } = await this.load(user, id);
    if (row.kind !== 'PROTOCOL_REVIEW' || row.subject.source !== 'SWAP_GAP') {
      throw new NotFoundException('Este caso não é uma troca de exercício sem equivalente.');
    }
    return { actor, row };
  }

  async swapOptions(user: AuthenticatedUser, id: string) {
    const { row } = await this.swapGapCase(user, id);
    const fromExerciseId = row.subject.fromExerciseId ?? '';
    const options = (await this.protocols.swapOptions(row.userId)).filter(
      (option) => option.id !== fromExerciseId,
    );
    const fromName =
      this.protocols.exerciseNames([fromExerciseId])[fromExerciseId] ?? fromExerciseId;
    return { fromExerciseId, fromName, options };
  }

  async substituteForCase(
    user: AuthenticatedUser,
    id: string,
    toExerciseId: string,
    now: Date = new Date(),
  ) {
    const { actor, row } = await this.swapGapCase(user, id);
    this.assertCanAct(actor, row.domain as ExceptionDomain);
    if (row.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');
    const fromExerciseId = row.subject.fromExerciseId ?? '';
    const allowed = await this.protocols.swapOptions(row.userId, now);
    const chosen = allowed.find((option) => option.id === toExerciseId);
    if (!chosen || toExerciseId === fromExerciseId) {
      throw new BadRequestException(
        'Esse exercício não está entre os seguros e viáveis para este aluno.',
      );
    }
    const reason = (row.subject.reason ?? 'OTHER') as Extract<
      CoachingAction,
      { type: 'SUBSTITUTE_EXERCISE' }
    >['reason'];
    const action = {
      type: 'SUBSTITUTE_EXERCISE' as const,
      planSessionKey: row.subject.planSessionKey ?? '',
      fromExerciseId,
      toExerciseId,
      reason,
      scope: 'PLAN' as const,
    };
    const executed = await this.db.runAsSystem(async (tx) => {
      const [locked] = await tx
        .select({ status: exceptionCases.status })
        .from(exceptionCases)
        .where(eq(exceptionCases.id, id))
        .for('update');
      if (!locked || locked.status === 'RESOLVED')
        throw new ConflictException('Caso já resolvido.');
      const [timezone] = await tx
        .select({ tz: users.timezone })
        .from(users)
        .where(eq(users.id, row.userId));
      const [proposal] = await tx
        .insert(coachingProposals)
        .values({
          userId: row.userId,
          taskId: 'staff.choose_substitute',
          actionType: action.type,
          action,
          rationale: [
            'O profissional escolheu o exercício: não havia equivalente seguro automático.',
          ],
          evidence: [],
          assumptions: [],
          uncertainty: 'LOW',
          expectedOutcome: 'O aluno treina sem o exercício que não pode ou não quer fazer.',
          stateVersion: 0,
          status: 'ACCEPTED',
          expiresAt: now,
        })
        .returning({ id: coachingProposals.id });
      if (!proposal) throw new Error('falha ao gravar a proposta da troca');
      const [decision] = await tx
        .insert(coachingDecisions)
        .values({
          userId: row.userId,
          proposalId: proposal.id,
          verdict: 'EXECUTE',
          reasons: [`Troca escolhida por profissional (${actor.council ?? 'ADMIN'}).`],
          decidedBy: 'STAFF',
          staffId: actor.staffId,
        })
        .returning({ id: coachingDecisions.id });
      if (!decision) throw new Error('falha ao gravar a decisão da troca');
      const result = await this.commands.substituteExercise(
        tx,
        row.userId,
        action,
        decision.id,
        todayIn(timezone?.tz ?? null, now),
      );
      await this.pipeline.recordExecution(tx, {
        userId: row.userId,
        decisionId: decision.id,
        command: result.command,
        status: result.result.applied === true ? 'SUCCEEDED' : 'FAILED',
        result: result.result,
      });
      if (result.result.applied !== true) {
        throw new ConflictException(
          'Não foi possível aplicar a troca: o exercício não está mais no protocolo ativo.',
        );
      }
      await this.signReleasedPlan(tx, action, result, actor.staffId, now);
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: now,
          assignedStaffId: actor.staffId,
          resolution: {
            outcome: 'APPROVED',
            note: `Trocado por ${chosen.name}.`,
            decisionId: decision.id,
          },
        })
        .where(eq(exceptionCases.id, id));
      await this.recordResolved(tx, row.userId, id, row.kind, 'APPROVED');
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.substitute',
        entityType: 'exception_case',
        entityId: id,
        changes: { fromExerciseId, toExerciseId },
      });
      return result;
    });
    await this.outbox.flushSoon();
    await this.notifyAfterRelease(row.userId, id, { executed, action });
    return { id, status: 'RESOLVED' as const };
  }

  async anamnesisOf(user: AuthenticatedUser, id: string) {
    const { actor, row } = await this.load(user, id);
    const view = await this.anamnesis.submittedAnswersOf(row.userId);
    if (!view) throw new NotFoundException('O aluno não tem anamnese enviada.');
    await this.db.runAsSystem((tx) =>
      this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'exception.anamnesis_viewed',
        entityType: 'exception_case',
        entityId: id,
        changes: { kind: row.kind },
      }),
    );
    return view;
  }

  async activeProtocol(
    user: AuthenticatedUser,
    studentId: string,
    kind: 'TRAINING' | 'NUTRITION',
    now: Date = new Date(),
  ) {
    const actor = await this.actorOf(user);
    const action = await this.protocols.activeAction(studentId, kind);
    if (!action) throw new NotFoundException('O aluno não tem protocolo ativo desse tipo.');
    return this.protocols.view(studentId, action, this.canAct(actor, kind), now, true);
  }

  async startManualProtocol(
    user: AuthenticatedUser,
    studentId: string,
    request: ManualProtocolRequest,
    now: Date = new Date(),
  ): Promise<ManualProtocolResponse> {
    const actor = await this.actorOf(user);
    this.assertCanAct(actor, request.kind);
    await this.assertStudent(studentId);
    const failureCaseId = request.failureCaseId;
    if (failureCaseId) await this.openFailureOf(studentId, failureCaseId);

    let created: { exceptionCaseId: string } | null;
    try {
      if (request.kind === 'TRAINING') {
        await this.db.runAsSystem((tx) =>
          this.commands.setModalities(tx, studentId, request.modalities),
        );
        created = await this.generation.createManualTrainingDraft(
          studentId,
          request.modalities,
          now,
        );
      } else {
        created = await this.generation.createNutritionDraftFromFailure(
          studentId,
          request.failureCaseId,
          now,
        );
      }
    } catch (error) {
      if (error instanceof PlanningBlocked) {
        throw new ConflictException(`Não foi possível montar o rascunho: ${error.message}.`);
      }
      throw error;
    }
    if (!created) {
      throw new ConflictException(
        'A última tentativa da IA não deixou um plano aproveitável. Use “Regerar protocolo”.',
      );
    }
    const exceptionCaseId = created.exceptionCaseId;
    await this.db.runAsSystem(async (tx) => {
      if (failureCaseId) {
        await tx
          .update(exceptionCases)
          .set({
            status: 'RESOLVED',
            resolvedAt: now,
            assignedStaffId: actor.staffId,
            resolution: {
              outcome: 'MANUAL_DRAFT',
              note: 'Substituído por um rascunho montado pelo profissional.',
              draftCaseId: exceptionCaseId,
            },
          })
          .where(and(eq(exceptionCases.id, failureCaseId), eq(exceptionCases.status, 'OPEN')));
        await this.recordResolved(tx, studentId, failureCaseId, 'DECISION_FAILURE', 'MANUAL_DRAFT');
      }
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: studentId,
        action: 'protocol.manual_draft',
        entityType: 'exception_case',
        entityId: exceptionCaseId,
        changes: {
          kind: request.kind,
          modalities: request.kind === 'TRAINING' ? request.modalities : null,
          failureCaseId: failureCaseId ?? null,
        },
      });
    });
    await this.outbox.flushSoon();
    return { exceptionCaseId };
  }

  async requestModalityProtocol(
    user: AuthenticatedUser,
    studentId: string,
    request: ModalityProtocolRequest,
  ): Promise<{ status: 'QUEUED' }> {
    const actor = await this.actorOf(user);
    this.assertCanAct(actor, 'TRAINING');
    await this.assertStudent(studentId);
    const label = modalitiesLabel(uniqueModalities(request.modalities));
    const instruction = [
      `O profissional definiu as modalidades do aluno: ${label}.`,
      request.instruction?.trim(),
    ]
      .filter(Boolean)
      .join(' ');
    await this.db.runAsSystem(async (tx) => {
      const change = await this.commands.setModalities(tx, studentId, request.modalities);
      await this.events.record(tx, {
        userId: studentId,
        type: 'RoutineChangeRequested',
        payload: {
          instruction: instruction.slice(0, EVENT_TEXT_MAX_CHARS),
          modalityAdded: change.added[0] ?? null,
          requestedBy: 'PROFESSIONAL',
        },
      });
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: studentId,
        action: 'protocol.modalities_requested',
        entityType: 'student',
        entityId: studentId,
        changes: { modalities: request.modalities, added: change.added, removed: change.removed },
      });
    });
    await this.outbox.flushSoon();
    return { status: 'QUEUED' };
  }

  private async assertStudent(studentId: string): Promise<void> {
    const [student] = await this.db.runAsSystem((tx) =>
      tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, studentId), eq(users.role, 'USER'))),
    );
    if (!student) throw new NotFoundException('Aluno não encontrado.');
  }

  private async openFailureOf(studentId: string, failureCaseId: string): Promise<void> {
    const [failure] = await this.db.runAsSystem((tx) =>
      tx
        .select({ kind: exceptionCases.kind, status: exceptionCases.status })
        .from(exceptionCases)
        .where(and(eq(exceptionCases.id, failureCaseId), eq(exceptionCases.userId, studentId))),
    );
    if (!failure || failure.kind !== 'DECISION_FAILURE') {
      throw new NotFoundException('Caso de falha não encontrado.');
    }
    if (failure.status === 'RESOLVED') throw new ConflictException('Caso já resolvido.');
  }

  async amendProtocol(
    user: AuthenticatedUser,
    studentId: string,
    request: EditProtocolRequest,
    now: Date = new Date(),
  ) {
    const actor = await this.actorOf(user);
    this.assertCanAct(actor, request.kind);
    const action = await this.protocols.activeAction(studentId, request.kind);
    if (!action) throw new NotFoundException('O aluno não tem protocolo ativo desse tipo.');
    const edited = await this.protocols.validate(studentId, action, request, now, true);
    const amended = await this.db.runAsSystem(async (tx) => {
      const [timezone] = await tx
        .select({ tz: users.timezone })
        .from(users)
        .where(eq(users.id, studentId));
      const today = todayIn(timezone?.tz ?? null, now);
      const result =
        edited.kind === 'TRAINING'
          ? await this.commands.amendTrainingPlan(tx, studentId, edited.structure, today)
          : await this.commands.amendNutritionPlan(tx, studentId, edited.structure);
      if (!result) throw new ConflictException('O protocolo ativo mudou. Recarregue a tela.');
      await this.signPlan(tx, request.kind, result.planId, actor.staffId, now);
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: studentId,
        action: 'protocol.amend',
        entityType: request.kind === 'TRAINING' ? 'training_plan' : 'nutrition_plan',
        entityId: result.planId,
        changes: {
          previousPlanId: action.planId,
          kind: request.kind,
          ...(edited.advisories ? { advisories: edited.advisories } : {}),
        },
      });
      return result;
    });
    await this.outbox.flushSoon();
    await this.sendToStudent(
      studentId,
      msg.protocolAmendedMessage(
        request.kind,
        await this.links.shortUrl(
          studentId,
          request.kind === 'NUTRITION' ? { next: '/alimentacao' } : {},
        ),
      ),
      `amend_${amended.planId}`,
    );
    return { planId: amended.planId, kind: request.kind };
  }

  private async publishProposalOf(row: { subject: Record<string, string> }) {
    const proposalId = row.subject.proposalId;
    const [proposal] = proposalId
      ? await this.db.runAsSystem((tx) =>
          tx
            .select({ action: coachingProposals.action, status: coachingProposals.status })
            .from(coachingProposals)
            .where(eq(coachingProposals.id, proposalId)),
        )
      : [];
    if (!proposal || !isPublishPlanAction(proposal.action)) {
      throw new NotFoundException('Este caso não tem protocolo para revisar.');
    }
    return { action: proposal.action, pending: proposal.status === 'PENDING' };
  }

  async decisionsOf(userId: string) {
    return this.db.runAsSystem((tx) =>
      tx
        .select({
          proposalId: coachingProposals.id,
          action: coachingProposals.actionType,
          rationale: coachingProposals.rationale,
          assumptions: coachingProposals.assumptions,
          uncertainty: coachingProposals.uncertainty,
          verdict: coachingDecisions.verdict,
          decidedBy: coachingDecisions.decidedBy,
          reasons: coachingDecisions.reasons,
          command: decisionExecutions.command,
          createdAt: coachingProposals.createdAt,
        })
        .from(coachingProposals)
        .leftJoin(coachingDecisions, eq(coachingDecisions.proposalId, coachingProposals.id))
        .leftJoin(decisionExecutions, eq(decisionExecutions.decisionId, coachingDecisions.id))
        .where(eq(coachingProposals.userId, userId))
        .orderBy(desc(coachingProposals.createdAt))
        .limit(50),
    );
  }

  private assertCanAct(actor: Actor, domain: ExceptionDomain): void {
    if (actor.role === 'PROFESSIONAL' && !actor.councilActive) {
      throw new ForbiddenException('Seu registro no conselho não está ativo.');
    }
    if (!this.canAct(actor, domain)) {
      throw new ForbiddenException('Este caso é de outro domínio profissional.');
    }
  }

  private recordResolved(
    tx: TenantTransaction,
    userId: string,
    exceptionCaseId: string,
    kind: string,
    outcome:
      | 'APPROVED'
      | 'AUTO_RELEASED'
      | 'REJECTED'
      | 'RESOLVED'
      | 'ADJUSTMENT_REQUESTED'
      | 'REGENERATION_REQUESTED'
      | 'MANUAL_DRAFT'
      | 'SUPERSEDED',
  ) {
    return this.events.record(tx, {
      userId,
      type: 'ExceptionResolved',
      payload: { exceptionCaseId, kind, outcome },
    });
  }

  private async sendToStudent(userId: string, text: string, exceptionId: string): Promise<void> {
    await this.store.persistTurn({
      userId,
      direction: 'OUTBOUND',
      content: text,
      validationPassed: true,
    });
    const job: WhatsappOutboundJob = {
      userId,
      type: 'CONVERSATION_MESSAGE',
      text,
      dedupeId: `exception_${exceptionId}`,
      recorded: true,
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'agent-message', job, {
      jobId: `agent-message_exception_${exceptionId}`,
    });
  }
}
