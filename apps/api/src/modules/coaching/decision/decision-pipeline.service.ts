import { Injectable } from '@nestjs/common';
import { and, eq, gt } from 'drizzle-orm';

import {
  ACTION_DOMAIN,
  actionTypeName,
  humanizeSystemText,
  type CoachingProposal,
  type DecisionVerdict,
  type SafetyScope,
  type SafetySeverity,
} from '@movivo/shared';

import {
  coachingDecisions,
  coachingProposals,
  decisionExecutions,
  exceptionCases,
  safetyEvents,
  users,
} from '../../../core/database/schema';
import type { TenantTransaction } from '../../../core/database/tenant-database.service';
import { DomainEventRecorder } from '../../domain-events/domain-event-recorder';
import {
  evaluateAction,
  hasAutoRelease,
  isPlanPublication,
  isProtocolChange,
  REVIEW_REQUEST_HOLD_MS,
} from '../policy/autonomy-policy';
import { reviewWindowMs } from '../policy/protocol-review-window';
import { PublishedPolicies } from '../policy/published-policies';

const PROPOSAL_TTL_DAYS = 7;
const DAY_MS = 86_400_000;

export interface DecideInput {
  userId: string;
  taskId: string;
  triggerEventId: string | null;
  proposal: CoachingProposal;
  stateVersion: number;
  modelRunId: string | null;
  sessionPlannedMinutes?: number;
  extraSessionsThisWeek?: number;
  professionalDraft?: boolean;
  clinicalNutritionReview?: boolean;
}

export interface DecisionOutcome {
  proposalId: string;
  decisionId: string;
  verdict: DecisionVerdict;
  reasons: string[];
  policyVersion: number | null;
  exceptionCaseId: string | null;
}

@Injectable()
export class DecisionPipeline {
  constructor(
    private readonly policies: PublishedPolicies,
    private readonly events: DomainEventRecorder,
  ) {}

  async decide(tx: TenantTransaction, input: DecideInput): Promise<DecisionOutcome> {
    const { userId, proposal } = input;
    const signals = await tx
      .select({
        kind: safetyEvents.kind,
        severity: safetyEvents.severity,
        scope: safetyEvents.scope,
      })
      .from(safetyEvents)
      .where(and(eq(safetyEvents.userId, userId), eq(safetyEvents.status, 'ACTIVE')));
    const [reviewCase] = await tx
      .select({ id: exceptionCases.id })
      .from(exceptionCases)
      .where(
        and(
          eq(exceptionCases.userId, userId),
          eq(exceptionCases.kind, 'STUDENT_REVIEW_REQUEST'),
          eq(exceptionCases.status, 'OPEN'),
          gt(exceptionCases.createdAt, new Date(Date.now() - REVIEW_REQUEST_HOLD_MS)),
        ),
      )
      .limit(1);

    const [student] = await tx
      .select({ requiresProfessionalReview: users.requiresProfessionalReview })
      .from(users)
      .where(eq(users.id, userId));

    const policy = await this.policies.autonomy();
    const verdict = input.professionalDraft
      ? {
          verdict: 'ESCALATE' as const,
          reasons: ['protocolo montado pelo profissional: sai para o aluno quando ele aprovar'],
          policyVersion: policy?.version ?? null,
        }
      : evaluateAction(
          proposal.action,
          {
            activeSignals: signals.map((s) => ({
              kind: s.kind,
              severity: s.severity as SafetySeverity,
              scope: s.scope as SafetyScope,
            })),
            uncertainty: proposal.uncertainty,
            reviewRequested: reviewCase !== undefined,
            sessionPlannedMinutes: input.sessionPlannedMinutes,
            extraSessionsThisWeek: input.extraSessionsThisWeek,
            requiresProfessionalReview: student?.requiresProfessionalReview ?? false,
            clinicalNutritionReview: input.clinicalNutritionReview ?? false,
          },
          policy,
        );

    const [row] = await tx
      .insert(coachingProposals)
      .values({
        userId,
        triggerEventId: input.triggerEventId,
        taskId: input.taskId,
        actionType: proposal.action.type,
        action: proposal.action,
        rationale: proposal.rationale,
        evidence: proposal.evidence,
        assumptions: proposal.assumptions,
        uncertainty: proposal.uncertainty,
        expectedOutcome: proposal.expectedOutcome,
        stateVersion: input.stateVersion,
        modelRunId: input.modelRunId,
        status: verdict.verdict === 'EXECUTE' ? 'ACCEPTED' : 'PENDING',
        expiresAt: new Date(Date.now() + PROPOSAL_TTL_DAYS * DAY_MS),
      })
      .returning({ id: coachingProposals.id });
    if (!row) throw new Error('falha ao gravar a proposta');

    const [decision] = await tx
      .insert(coachingDecisions)
      .values({
        userId,
        proposalId: row.id,
        verdict: verdict.verdict,
        policyVersionId: policy?.documentId ?? null,
        reasons: verdict.reasons,
        decidedBy: 'POLICY_ENGINE',
      })
      .returning({ id: coachingDecisions.id });
    if (!decision) throw new Error('falha ao gravar a decisão');

    await this.events.record(tx, {
      userId,
      type: 'ProposalCreated',
      payload: { proposalId: row.id, action: proposal.action.type, taskId: input.taskId },
    });
    await this.events.record(tx, {
      userId,
      type: 'DecisionMade',
      payload: { decisionId: decision.id, proposalId: row.id, verdict: verdict.verdict },
    });

    let exceptionCaseId: string | null = null;
    if (verdict.verdict === 'ASK' || verdict.verdict === 'ESCALATE') {
      exceptionCaseId = await this.openException(
        tx,
        input,
        row.id,
        decision.id,
        verdict.reasons,
        verdict.verdict,
      );
    }
    return {
      proposalId: row.id,
      decisionId: decision.id,
      verdict: verdict.verdict,
      reasons: verdict.reasons,
      policyVersion: verdict.policyVersion,
      exceptionCaseId,
    };
  }

  async recordExecution(
    tx: TenantTransaction,
    input: {
      userId: string;
      decisionId: string;
      command: string;
      status: 'SUCCEEDED' | 'FAILED' | 'SKIPPED';
      result: Record<string, unknown>;
    },
  ): Promise<void> {
    await tx.insert(decisionExecutions).values({
      userId: input.userId,
      decisionId: input.decisionId,
      command: input.command,
      status: input.status,
      result: input.result,
    });
    await this.events.record(tx, {
      userId: input.userId,
      type: 'DecisionExecuted',
      payload: { decisionId: input.decisionId, command: input.command, status: input.status },
    });
  }

  private async openException(
    tx: TenantTransaction,
    input: DecideInput,
    proposalId: string,
    decisionId: string,
    reasons: string[],
    verdict: DecisionVerdict,
  ): Promise<string> {
    const domain = ACTION_DOMAIN[input.proposal.action.type];
    const action = input.proposal.action;
    const protocol = isProtocolChange(action);
    const optional = hasAutoRelease(action) && verdict === 'ASK';
    const kind = protocol ? 'PROTOCOL_REVIEW' : 'NO_APPLICABLE_POLICY';
    const [exception] = await tx
      .insert(exceptionCases)
      .values({
        userId: input.userId,
        kind,
        priority: protocol && !optional ? 'HIGH' : 'NORMAL',
        domain:
          domain === 'NUTRITION' ? 'NUTRITION' : domain === 'TRAINING' ? 'TRAINING' : 'GENERAL',
        subject: { proposalId, decisionId },
        reviewUrgency: protocol ? (optional ? 'OPTIONAL' : 'MANDATORY') : null,
        autoReleaseAt: optional ? new Date(Date.now() + reviewWindowMs(action)) : null,
        summary: humanizeSystemText(
          input.professionalDraft
            ? `Protocolo montado pelo profissional, em edição. ${input.proposal.rationale.join(' ')}`
            : isPlanPublication(action)
              ? `Protocolo gerado pela IA aguardando revisão. ${reasons.join(' ')} ${input.proposal.rationale.join(' ')}`
              : protocol
                ? `Mudança da IA no protocolo aguardando revisão (${actionTypeName(action.type)}). ${reasons.join(' ')} ${input.proposal.rationale.join(' ')}`
                : `A política exige decisão humana para ${actionTypeName(action.type)}. ${reasons.join('. ')}. Proposta: ${input.proposal.rationale.join(' ')}`,
        ).slice(0, 1_500),
      })
      .returning({
        id: exceptionCases.id,
        reviewUrgency: exceptionCases.reviewUrgency,
        autoReleaseAt: exceptionCases.autoReleaseAt,
      });
    if (!exception) throw new Error('falha ao abrir o caso de exceção');
    await this.events.record(tx, {
      userId: input.userId,
      type: 'ExceptionOpened',
      payload: {
        exceptionCaseId: exception.id,
        kind,
        reviewUrgency: exception.reviewUrgency,
        autoReleaseAt: exception.autoReleaseAt?.toISOString() ?? null,
      },
    });
    return exception.id;
  }

  async openCase(
    tx: TenantTransaction,
    input: {
      userId: string;
      kind:
        | 'DECISION_FAILURE'
        | 'STUDENT_REVIEW_REQUEST'
        | 'NO_APPLICABLE_POLICY'
        | 'PROTOCOL_REVIEW'
        | 'CONVERSATION_TAKEOVER'
        | 'MEDICAL_EXAM';
      domain: 'TRAINING' | 'NUTRITION' | 'MEDICAL' | 'GENERAL';
      summary: string;
      subject: Record<string, string>;
      priority?: 'LOW' | 'NORMAL' | 'HIGH' | 'URGENT';
      mandatoryReview?: boolean;
      diagnostics?: Record<string, unknown>;
    },
  ): Promise<string> {
    const mandatory = input.kind === 'DECISION_FAILURE' || input.mandatoryReview === true;
    const [exception] = await tx
      .insert(exceptionCases)
      .values({
        userId: input.userId,
        kind: input.kind,
        priority: input.priority ?? 'NORMAL',
        domain: input.domain,
        subject: input.subject,
        reviewUrgency: mandatory ? 'MANDATORY' : null,
        summary: input.summary.slice(0, 1_500),
        diagnostics: input.diagnostics ?? null,
      })
      .returning({ id: exceptionCases.id });
    if (!exception) throw new Error('falha ao abrir o caso de exceção');
    await this.events.record(tx, {
      userId: input.userId,
      type: 'ExceptionOpened',
      payload: {
        exceptionCaseId: exception.id,
        kind: input.kind,
        reviewUrgency: mandatory ? 'MANDATORY' : null,
        autoReleaseAt: null,
      },
    });
    return exception.id;
  }

  openFailureCase(
    tx: TenantTransaction,
    input: {
      userId: string;
      domain: 'TRAINING' | 'NUTRITION' | 'GENERAL';
      summary: string;
      subject: Record<string, string>;
      priority?: 'LOW' | 'NORMAL' | 'HIGH';
      diagnostics?: Record<string, unknown>;
    },
  ): Promise<string> {
    return this.openCase(tx, { ...input, kind: 'DECISION_FAILURE' });
  }
}
