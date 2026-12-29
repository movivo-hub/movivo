import { Inject, Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { and, asc, desc, eq, gt, gte, isNull, lte, ne } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  canActOnCase,
  fuelingProtocolSchema,
  type Council,
  type FuelingFeedback,
  type FuelingProtocol,
  type FuelingProtocolStage,
  type FuelingTrialPlan,
  type RaceView,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import {
  coachingDecisions,
  coachingProposals,
  exceptionCases,
  fuelingTrials,
  planSessions,
  raceFuelingProtocols,
  scheduledSessions,
  sessionExecutions,
  staff,
  studentConstraints,
  studentRaces,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { DomainEventBus } from '../../core/event-bus/event-bus.service';
import {
  FUELING_FEEDBACK_EVENT,
  type RaceInboundEvent,
  type RaceInboundResult,
} from '../../core/event-bus/events';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { daysBetween } from '../../core/time/student-clock';
import { AuditService } from '../admin/audit.service';
import { DecisionPipeline } from '../coaching/decision/decision-pipeline.service';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { QUEUE } from '../jobs/jobs.config';
import { PlanDocumentRegistry } from '../jobs/plan-document.registry';
import { QueueManager } from '../jobs/queue-manager.service';
import {
  WHATSAPP_BUBBLE_SEPARATOR,
  type WhatsappOutboundJob,
} from '../jobs/whatsapp-outbound.contract';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { todayIn } from '../planning/plan-generation.service';
import { StudentStateReader } from '../student-state/student-state.reader';
import { adaptAfterTrial, scaleTrial } from './fueling-adapt';
import { fallbackProtocol } from './fueling-fallback';
import { expectedRaceMinutes, fuelingLimits, raceFuelingRules } from './fueling-limits';
import { measuredByTrials, readAthlete } from './race-data';
import { raceFuelingPdf, raceFuelingPdfFileName } from '../planning/protocol-pdf';
import {
  feedbackAckText,
  feedbackRequestText,
  fuelingDeliveryText,
  raceTitle,
  trialReminderText,
} from './race-messages';
import { fuelingViolations, raceFuelingTask, readFuelingFeedbackTask } from './race-tasks';
import { protocolView, type FuelingJob } from './race.service';

const FEEDBACK_TTL_SECONDS = 48 * 3_600;
const TRIAL_SPACING_DAYS = 6;
const LONG_SESSION_MINUTES = 45;
const QUALITY_KINDS = ['TEMPO', 'THRESHOLD', 'INTERVALS', 'HILLS', 'FARTLEK', 'RACE'];
const REMINDER_HOUR = 18;

export interface Actor {
  staffId: string;
}

function addDays(day: string, days: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

@Injectable()
export class RaceFuelingService implements OnModuleInit, OnModuleDestroy {
  private unregister?: () => void;

  constructor(
    private readonly db: TenantDatabase,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly pipeline: DecisionPipeline,
    private readonly bus: DomainEventBus,
    private readonly outbox: OutboxRelay,
    private readonly queues: QueueManager,
    private readonly documents: PlanDocumentRegistry,
    private readonly audit: AuditService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RaceFuelingService.name);
  }

  onModuleInit(): void {
    this.unregister = this.bus.register<RaceInboundEvent, RaceInboundResult>(
      FUELING_FEEDBACK_EVENT,
      (event) => this.feedbackInbound(event),
    );
    this.documents.register({ render: (userId) => this.renderPdf(userId) }, ['prova']);
  }

  onModuleDestroy(): void {
    this.unregister?.();
  }

  async generate(job: FuelingJob, now: Date = new Date()): Promise<string> {
    const { userId, raceId, stage } = job;
    const today = await this.todayOf(userId, now);
    const nutrition = await this.methodology.publishedOf('NUTRITION');
    const rules = raceFuelingRules(nutrition?.parameters);
    const context = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select()
        .from(studentRaces)
        .where(and(eq(studentRaces.id, raceId), eq(studentRaces.userId, userId)));
      if (!race || race.status !== 'ACTIVE' || race.priority !== 'A' || race.raceDate <= today) {
        return null;
      }
      const athlete = await readAthlete(tx, userId, today);
      const measured = await measuredByTrials(tx, userId, raceId);
      const [initial] = await tx
        .select()
        .from(raceFuelingProtocols)
        .where(
          and(
            eq(raceFuelingProtocols.raceId, raceId),
            eq(raceFuelingProtocols.stage, 'INITIAL'),
            eq(raceFuelingProtocols.status, 'ACTIVE'),
          ),
        )
        .limit(1);
      const trials = await tx
        .select()
        .from(fuelingTrials)
        .where(eq(fuelingTrials.raceId, raceId))
        .orderBy(asc(fuelingTrials.stage));
      const restrictions = await tx
        .select({ constraint: studentConstraints.constraint })
        .from(studentConstraints)
        .where(and(eq(studentConstraints.userId, userId), isNull(studentConstraints.supersededAt)));
      return { race, athlete, measured, initial, trials, restrictions };
    });
    if (!context) return 'SKIPPED';
    const { race, athlete, measured, initial } = context;
    if (stage === 'FINAL' && !initial) return 'SKIPPED';

    const limits = fuelingLimits({
      rules,
      raceKind: race.details.kind,
      expectedMinutes: expectedRaceMinutes({
        raceKind: race.details.kind,
        distanceMeters: race.details.distanceMeters,
        recommendedTargetSeconds: race.assessment?.recommendedTargetSeconds ?? null,
        projectedSlowSeconds: race.assessment?.projectedRange?.slowSeconds ?? null,
      }),
      bodyMassKg: athlete.bodyMassKg,
      climate: race.details.climate ?? null,
      daysUntilRace: daysBetween(today, race.raceDate),
      sweatRateMlPerHour: measured.sweatRateMlPerHour,
      clinical: athlete.clinical,
    });
    const effectiveLimits =
      stage === 'FINAL'
        ? {
            ...limits,
            trialsRequired: 0,
            ergogenics: limits.ergogenics.filter((e) =>
              initial?.protocol.ergogenics.some((k) => k.kind === e.kind),
            ),
          }
        : limits;

    let protocol: FuelingProtocol;
    let fromModel = true;
    try {
      protocol = (
        await this.runner.run(
          raceFuelingTask,
          {
            stage,
            race: {
              kind: race.details.kind,
              distanceMeters: race.details.distanceMeters,
              date: race.details.date,
              startTime: race.details.startTime ?? null,
              climate: race.details.climate ?? null,
            },
            limits: effectiveLimits,
            testedTargets: stage === 'FINAL' ? (initial?.protocol.targets ?? null) : null,
            trialHistory: context.trials
              .filter((trial) => trial.protocolId === initial?.id)
              .map((trial) => ({
                stage: trial.stage,
                focus: trial.focus,
                status: trial.status,
                summary: trialSummary(trial.plan, trial.feedback, trial.adjustment),
              })),
            dietaryRestrictions: context.restrictions.flatMap((row) =>
              row.constraint.kind === 'DIETARY_RESTRICTION' ? [row.constraint.restriction] : [],
            ),
            ...(job.instruction ? { professionalInstruction: job.instruction } : {}),
          },
          { userId, sources: this.sources(userId, now) },
        )
      ).output;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn({ userId, taskId: error.taskId }, 'protocolo de prova pela reserva');
      protocol = fallbackProtocol(effectiveLimits, stage, initial?.protocol ?? null);
      fromModel = false;
    }

    const created = await this.db.runAsUser(userId, 'USER', async (tx) => {
      await this.supersedePending(tx, raceId, stage);
      const [last] = await tx
        .select({ version: raceFuelingProtocols.version })
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.raceId, raceId))
        .orderBy(desc(raceFuelingProtocols.version))
        .limit(1);
      const [row] = await tx
        .insert(raceFuelingProtocols)
        .values({
          userId,
          raceId,
          version: (last?.version ?? 0) + 1,
          stage,
          status: 'PENDING_REVIEW',
          limits: effectiveLimits,
          protocol,
          clinical: athlete.clinical,
        })
        .returning({ id: raceFuelingProtocols.id });
      if (!row) throw new Error('falha ao gravar o protocolo da prova');
      const outcome = await this.pipeline.decide(tx, {
        userId,
        taskId: raceFuelingTask.id,
        triggerEventId: null,
        stateVersion: 0,
        modelRunId: null,
        clinicalNutritionReview: athlete.clinical,
        proposal: {
          action: { type: 'PUBLISH_RACE_FUELING', protocolId: row.id },
          rationale: [
            `Protocolo de suplementação ${stage === 'FINAL' ? 'final (ajustado pelos testes)' : 'inicial, com os testes nos treinos'} para ${raceTitle(race.details)}.`,
            ...(athlete.clinical
              ? [
                  `Caso clínico (${athlete.clinicalReasons.join('; ')}): sem recurso ergogênico automático.`,
                ]
              : []),
            ...(fromModel
              ? []
              : ['Protocolo de reserva montado pelo sistema: revise alimentos e doses.']),
          ].map((line) => line.slice(0, 300)),
          evidence: [`raceId:${raceId}`],
          assumptions: limits.bodyMassKg === null ? ['Peso não informado: sem doses por kg.'] : [],
          uncertainty: fromModel ? 'LOW' : 'MEDIUM',
          expectedOutcome:
            'O aluno chega à prova com a estratégia de carboidrato, hidratação e sódio testada e tolerada.',
        },
      });
      let releaseAt: Date | null = null;
      if (outcome.exceptionCaseId) {
        const [exception] = await tx
          .select({ autoReleaseAt: exceptionCases.autoReleaseAt })
          .from(exceptionCases)
          .where(eq(exceptionCases.id, outcome.exceptionCaseId));
        releaseAt = exception?.autoReleaseAt ?? null;
      }
      await tx
        .update(raceFuelingProtocols)
        .set({
          exceptionCaseId: outcome.exceptionCaseId,
          releaseAt,
          status: outcome.verdict === 'BLOCK' ? 'REJECTED' : 'PENDING_REVIEW',
        })
        .where(eq(raceFuelingProtocols.id, row.id));
      return { protocolId: row.id, verdict: outcome.verdict };
    });
    await this.outbox.flushSoon();
    this.logger.info(
      { event: 'race_fueling_generated', userId, stage, verdict: created.verdict, fromModel },
      'protocolo de prova na fila do nutricionista',
    );
    return created.verdict;
  }

  private async supersedePending(
    tx: TenantTransaction,
    raceId: string,
    stage: FuelingProtocolStage,
  ): Promise<void> {
    const pending = await tx
      .select({ id: raceFuelingProtocols.id, caseId: raceFuelingProtocols.exceptionCaseId })
      .from(raceFuelingProtocols)
      .where(
        and(
          eq(raceFuelingProtocols.raceId, raceId),
          eq(raceFuelingProtocols.stage, stage),
          eq(raceFuelingProtocols.status, 'PENDING_REVIEW'),
        ),
      );
    for (const row of pending) {
      await tx
        .update(raceFuelingProtocols)
        .set({ status: 'SUPERSEDED' })
        .where(eq(raceFuelingProtocols.id, row.id));
      if (!row.caseId) continue;
      const [exception] = await tx
        .select({ subject: exceptionCases.subject, status: exceptionCases.status })
        .from(exceptionCases)
        .where(eq(exceptionCases.id, row.caseId));
      if (!exception || exception.status === 'RESOLVED') continue;
      await tx
        .update(exceptionCases)
        .set({
          status: 'RESOLVED',
          resolvedAt: new Date(),
          resolution: { outcome: 'SUPERSEDED', note: 'Substituído por um protocolo mais novo.' },
        })
        .where(eq(exceptionCases.id, row.caseId));
      if (exception.subject.proposalId) {
        await tx
          .update(coachingProposals)
          .set({ status: 'SUPERSEDED' })
          .where(eq(coachingProposals.id, exception.subject.proposalId));
      }
    }
  }

  async onDecision(decisionId: string): Promise<boolean> {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ decidedBy: coachingDecisions.decidedBy, action: coachingProposals.action })
        .from(coachingDecisions)
        .innerJoin(coachingProposals, eq(coachingProposals.id, coachingDecisions.proposalId))
        .where(eq(coachingDecisions.id, decisionId)),
    );
    if (!row || (row.decidedBy !== 'STAFF' && row.decidedBy !== 'AUTO_RELEASE')) return false;
    if (row.action.type !== 'PUBLISH_RACE_FUELING') return false;
    return this.activate(row.action.protocolId);
  }

  async activate(protocolId: string, now: Date = new Date()): Promise<boolean> {
    const activated = await this.db.runAsSystem(async (tx) => {
      const [protocol] = await tx
        .select()
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.id, protocolId))
        .for('update');
      if (!protocol || protocol.status !== 'PENDING_REVIEW') return null;
      await tx
        .update(raceFuelingProtocols)
        .set({ status: 'SUPERSEDED' })
        .where(
          and(
            eq(raceFuelingProtocols.raceId, protocol.raceId),
            eq(raceFuelingProtocols.status, 'ACTIVE'),
            eq(raceFuelingProtocols.stage, protocol.stage),
          ),
        );
      await tx
        .update(raceFuelingProtocols)
        .set({ status: 'ACTIVE', releasedAt: now })
        .where(eq(raceFuelingProtocols.id, protocolId));
      if (protocol.stage === 'INITIAL') {
        await tx
          .update(fuelingTrials)
          .set({ status: 'SKIPPED' })
          .where(
            and(
              eq(fuelingTrials.raceId, protocol.raceId),
              eq(fuelingTrials.status, 'PLANNED'),
              ne(fuelingTrials.protocolId, protocolId),
            ),
          );
        if (protocol.protocol.trials.length > 0) {
          await tx.insert(fuelingTrials).values(
            protocol.protocol.trials.map((plan) => ({
              userId: protocol.userId,
              raceId: protocol.raceId,
              protocolId,
              stage: plan.stage,
              focus: plan.focus,
              plan,
            })),
          );
        }
      }
      const [race] = await tx
        .select({ details: studentRaces.details })
        .from(studentRaces)
        .where(eq(studentRaces.id, protocol.raceId));
      const [user] = await tx
        .select({ name: users.name, tz: users.timezone })
        .from(users)
        .where(eq(users.id, protocol.userId));
      return { protocol, race, user };
    });
    if (!activated?.race) return false;
    const { protocol, race, user } = activated;
    await this.scheduleTrials(protocol.userId, todayIn(user?.tz ?? null, now));
    const job: WhatsappOutboundJob = {
      userId: protocol.userId,
      type: 'CONVERSATION_MESSAGE',
      dedupeId: `race-fueling-ready_${protocolId}`,
      text: fuelingDeliveryText({
        firstName: user?.name?.trim().split(/\s+/)[0] || null,
        details: race.details,
        protocol: protocol.protocol,
        stage: protocol.stage as FuelingProtocolStage,
      }).join(WHATSAPP_BUBBLE_SEPARATOR),
      documents: [{ plan: 'prova', caption: 'Seu protocolo de suplementação da prova' }],
    };
    await this.queues.enqueue(QUEUE.whatsappOutbound, 'race-fueling', job, { jobId: job.dedupeId });
    this.logger.info(
      { event: 'race_fueling_released', userId: protocol.userId, stage: protocol.stage },
      'protocolo de prova liberado ao aluno',
    );
    return true;
  }

  async onRejected(exceptionCaseId: string): Promise<void> {
    await this.db.runAsSystem((tx) =>
      tx
        .update(raceFuelingProtocols)
        .set({ status: 'REJECTED' })
        .where(
          and(
            eq(raceFuelingProtocols.exceptionCaseId, exceptionCaseId),
            eq(raceFuelingProtocols.status, 'PENDING_REVIEW'),
          ),
        ),
    );
  }

  async scheduleTrials(userId: string, today: string): Promise<number> {
    return this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select({ id: studentRaces.id, raceDate: studentRaces.raceDate })
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            eq(studentRaces.status, 'ACTIVE'),
            eq(studentRaces.priority, 'A'),
          ),
        );
      if (!race) return 0;
      const [protocol] = await tx
        .select({ id: raceFuelingProtocols.id, limits: raceFuelingProtocols.limits })
        .from(raceFuelingProtocols)
        .where(
          and(
            eq(raceFuelingProtocols.raceId, race.id),
            eq(raceFuelingProtocols.stage, 'INITIAL'),
            eq(raceFuelingProtocols.status, 'ACTIVE'),
          ),
        );
      if (!protocol) return 0;
      await tx
        .update(fuelingTrials)
        .set({ scheduledSessionId: null, scheduledOn: null, remindedAt: null })
        .where(
          and(
            eq(fuelingTrials.protocolId, protocol.id),
            eq(fuelingTrials.status, 'PLANNED'),
            isNull(fuelingTrials.executionId),
            lte(fuelingTrials.scheduledOn, addDays(today, -1)),
          ),
        );
      const trials = await tx
        .select()
        .from(fuelingTrials)
        .where(eq(fuelingTrials.protocolId, protocol.id))
        .orderBy(asc(fuelingTrials.stage));
      const pending = trials.filter((t) => t.status === 'PLANNED' && !t.scheduledSessionId);
      if (pending.length === 0) return 0;
      const lastDay = addDays(race.raceDate, -protocol.limits.lastTrialDaysBefore);
      const sessions = await tx
        .select({
          id: scheduledSessions.id,
          date: scheduledSessions.scheduledOn,
          minutes: planSessions.estimatedMinutes,
          content: planSessions.content,
        })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, userId),
            eq(scheduledSessions.status, 'PLANNED'),
            gt(scheduledSessions.scheduledOn, today),
            lte(scheduledSessions.scheduledOn, lastDay),
          ),
        )
        .orderBy(asc(scheduledSessions.scheduledOn));
      const taken = new Set(trials.map((t) => t.scheduledSessionId).filter(Boolean));
      const usedDays = trials.flatMap((t) => (t.scheduledOn ? [t.scheduledOn] : []));
      let assigned = 0;
      for (const trial of pending) {
        const fits = sessions.filter((s) => {
          if (taken.has(s.id)) return false;
          if (usedDays.some((day) => Math.abs(daysBetween(day, s.date)) < TRIAL_SPACING_DAYS)) {
            return false;
          }
          const previous = trials.find((t) => t.stage === trial.stage - 1);
          if (previous?.scheduledOn && s.date <= previous.scheduledOn) return false;
          return sessionFits(trial.plan, s.content, s.minutes);
        });
        const chosen = fits[0];
        if (!chosen) break;
        await tx
          .update(fuelingTrials)
          .set({ scheduledSessionId: chosen.id, scheduledOn: chosen.date })
          .where(eq(fuelingTrials.id, trial.id));
        taken.add(chosen.id);
        usedDays.push(chosen.date);
        trial.scheduledOn = chosen.date;
        assigned += 1;
      }
      return assigned;
    });
  }

  async remind(userId: string, local: { date: string; hour: number }): Promise<number> {
    if (local.hour < REMINDER_HOUR) return 0;
    const tomorrow = addDays(local.date, 1);
    const due = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({
          id: fuelingTrials.id,
          plan: fuelingTrials.plan,
          protocolId: fuelingTrials.protocolId,
          title: planSessions.title,
        })
        .from(fuelingTrials)
        .innerJoin(scheduledSessions, eq(scheduledSessions.id, fuelingTrials.scheduledSessionId))
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(fuelingTrials.userId, userId),
            eq(fuelingTrials.status, 'PLANNED'),
            eq(fuelingTrials.scheduledOn, tomorrow),
            isNull(fuelingTrials.remindedAt),
          ),
        ),
    );
    for (const trial of due) {
      const total = await this.db.runAsUser(userId, 'USER', async (tx) => {
        const rows = await tx
          .select({ id: fuelingTrials.id })
          .from(fuelingTrials)
          .where(eq(fuelingTrials.protocolId, trial.protocolId));
        await tx
          .update(fuelingTrials)
          .set({ remindedAt: new Date() })
          .where(eq(fuelingTrials.id, trial.id));
        return rows.length;
      });
      await this.send(
        userId,
        `race-trial-reminder_${trial.id}`,
        trialReminderText({ trial: trial.plan, sessionTitle: trial.title, totalTrials: total }),
      );
    }
    return due.length;
  }

  async onSessionExecuted(userId: string, executionId: string): Promise<boolean> {
    const trial = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [execution] = await tx
        .select({ scheduledSessionId: sessionExecutions.scheduledSessionId })
        .from(sessionExecutions)
        .where(and(eq(sessionExecutions.id, executionId), eq(sessionExecutions.userId, userId)));
      if (!execution?.scheduledSessionId) return null;
      const [row] = await tx
        .select({ id: fuelingTrials.id, plan: fuelingTrials.plan })
        .from(fuelingTrials)
        .where(
          and(
            eq(fuelingTrials.scheduledSessionId, execution.scheduledSessionId),
            eq(fuelingTrials.status, 'PLANNED'),
            isNull(fuelingTrials.feedbackRequestedAt),
          ),
        );
      if (!row) return null;
      await tx
        .update(fuelingTrials)
        .set({ executionId, feedbackRequestedAt: new Date() })
        .where(eq(fuelingTrials.id, row.id));
      return row;
    });
    if (!trial) return false;
    await this.redis.set(this.awaitingKey(userId), trial.id, 'EX', FEEDBACK_TTL_SECONDS);
    await this.send(userId, `race-trial-feedback_${trial.id}`, feedbackRequestText(trial.plan));
    return true;
  }

  async feedbackInbound(event: RaceInboundEvent): Promise<RaceInboundResult> {
    const { userId } = event;
    const result = (
      handled: boolean,
      reply: string | null,
      status: RaceInboundResult['status'] = 'INFORMED',
    ): RaceInboundResult => ({
      handled,
      reply,
      status,
      intent: 'FUELING_FEEDBACK',
    });
    let trialId = await this.redis.get(this.awaitingKey(userId));
    if (!trialId && event.kind === 'FEEDBACK')
      trialId = await this.recentTrial(userId, new Date(event.now));
    if (!trialId) return result(false, null);
    const [trial] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ id: fuelingTrials.id, plan: fuelingTrials.plan, status: fuelingTrials.status })
        .from(fuelingTrials)
        .where(and(eq(fuelingTrials.id, trialId), eq(fuelingTrials.userId, userId))),
    );
    if (!trial || trial.status !== 'PLANNED') {
      await this.redis.del(this.awaitingKey(userId));
      return result(false, null);
    }
    try {
      const read = (
        await this.runner.run(
          readFuelingFeedbackTask,
          {
            message: event.text,
            trial: {
              focus: trial.plan.focus,
              carbGPerHour: trial.plan.carbGPerHour,
              fluidMlPerHour: trial.plan.fluidMlPerHour,
              ergogenic: trial.plan.ergogenic,
            },
          },
          { userId, sources: this.sources(userId, new Date(event.now)), persona: event.persona },
        )
      ).output;
      if (!read.complete || !read.feedback) {
        if (event.kind === 'PENDING' && !read.question) return result(false, null);
        return result(
          true,
          read.question || 'Me conta como ficou o estômago e a energia no treino?',
          'ASKED',
        );
      }
      const reply = await this.recordFeedback(userId, trial.id, read.feedback);
      await this.redis.del(this.awaitingKey(userId));
      return result(true, reply);
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      return event.kind === 'PENDING'
        ? result(false, null)
        : result(
            true,
            'Me conta: conseguiu seguir o plano de suplementação e como ficou o estômago, de 0 a 10?',
            'ASKED',
          );
    }
  }

  private async recentTrial(userId: string, now: Date): Promise<string | null> {
    const [row] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx
        .select({ id: fuelingTrials.id })
        .from(fuelingTrials)
        .where(
          and(
            eq(fuelingTrials.userId, userId),
            eq(fuelingTrials.status, 'PLANNED'),
            gte(
              fuelingTrials.feedbackRequestedAt,
              new Date(now.getTime() - FEEDBACK_TTL_SECONDS * 1000),
            ),
          ),
        )
        .orderBy(desc(fuelingTrials.feedbackRequestedAt))
        .limit(1),
    );
    return row?.id ?? null;
  }

  async recordFeedback(
    userId: string,
    trialId: string,
    feedback: FuelingFeedback,
  ): Promise<string> {
    const nutrition = await this.methodology.publishedOf('NUTRITION');
    const rules = raceFuelingRules(nutrition?.parameters);
    const outcome = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [trial] = await tx
        .select()
        .from(fuelingTrials)
        .where(and(eq(fuelingTrials.id, trialId), eq(fuelingTrials.userId, userId)));
      if (!trial || trial.status !== 'PLANNED') return null;
      const [protocol] = await tx
        .select()
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.id, trial.protocolId));
      if (!protocol) return null;
      const adaptation = adaptAfterTrial({
        targets: protocol.protocol.targets,
        limits: protocol.limits,
        feedback,
        testedErgogenic: trial.plan.ergogenic,
        maxBodyMassLossPct: rules.maxBodyMassLossPct,
      });
      const adjustment = adaptation.notes.join(' ').slice(0, 600);
      if (adaptation.repeatStage) {
        await tx
          .update(fuelingTrials)
          .set({
            feedback,
            adjustment,
            scheduledSessionId: null,
            scheduledOn: null,
            executionId: null,
            remindedAt: null,
            feedbackRequestedAt: null,
          })
          .where(eq(fuelingTrials.id, trialId));
      } else {
        await tx
          .update(fuelingTrials)
          .set({ status: 'DONE', feedback, adjustment, completedAt: new Date() })
          .where(eq(fuelingTrials.id, trialId));
      }
      const ergogenics = protocol.protocol.ergogenics.filter(
        (e) => e.kind !== adaptation.dropErgogenic,
      );
      await tx
        .update(raceFuelingProtocols)
        .set({
          protocol: { ...protocol.protocol, targets: adaptation.targets, ergogenics },
          limits: {
            ...protocol.limits,
            sweatRateMlPerHour: adaptation.sweatRateMlPerHour ?? protocol.limits.sweatRateMlPerHour,
          },
        })
        .where(eq(raceFuelingProtocols.id, protocol.id));
      const upcoming = await tx
        .select()
        .from(fuelingTrials)
        .where(and(eq(fuelingTrials.protocolId, protocol.id), eq(fuelingTrials.status, 'PLANNED')))
        .orderBy(asc(fuelingTrials.stage));
      for (const next of upcoming) {
        if (next.id === trialId) continue;
        if (adaptation.dropErgogenic && next.plan.ergogenic === adaptation.dropErgogenic) {
          await tx
            .update(fuelingTrials)
            .set({ status: 'SKIPPED', adjustment: 'Recurso retirado após o teste anterior.' })
            .where(eq(fuelingTrials.id, next.id));
          continue;
        }
        const scaled = scaleTrial(adaptation.targets, next.plan.focus);
        await tx
          .update(fuelingTrials)
          .set({ plan: { ...next.plan, ...scaled } })
          .where(eq(fuelingTrials.id, next.id));
      }
      const remaining = upcoming.filter(
        (t) => !(adaptation.dropErgogenic && t.plan.ergogenic === adaptation.dropErgogenic),
      );
      const next =
        remaining.find((t) => t.id !== trialId) ?? (adaptation.repeatStage ? trial : null);
      return {
        raceId: protocol.raceId,
        notes: adaptation.notes,
        next: next ? { ...next.plan, ...scaleTrial(adaptation.targets, next.plan.focus) } : null,
        finished: remaining.length === 0,
      };
    });
    if (!outcome) return 'Esse teste já estava registrado. Obrigado!';
    if (outcome.finished) {
      await this.queues.enqueue(
        QUEUE.raceFueling,
        'generate',
        { userId, raceId: outcome.raceId, stage: 'FINAL' } satisfies FuelingJob,
        { jobId: `race-fueling_${outcome.raceId}_FINAL` },
      );
    }
    this.logger.info(
      { event: 'race_trial_feedback', userId, finished: outcome.finished },
      'retorno do teste registrado',
    );
    return feedbackAckText(outcome.notes, outcome.next);
  }

  async ensureFinal(userId: string, today: string): Promise<boolean> {
    const due = await this.db.runAsUser(userId, 'USER', async (tx) => {
      const [race] = await tx
        .select({ id: studentRaces.id, raceDate: studentRaces.raceDate })
        .from(studentRaces)
        .where(
          and(
            eq(studentRaces.userId, userId),
            eq(studentRaces.status, 'ACTIVE'),
            eq(studentRaces.priority, 'A'),
          ),
        );
      if (!race || race.raceDate <= today) return null;
      const protocols = await tx
        .select({
          id: raceFuelingProtocols.id,
          stage: raceFuelingProtocols.stage,
          status: raceFuelingProtocols.status,
          limits: raceFuelingProtocols.limits,
        })
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.raceId, race.id));
      const initial = protocols.find((p) => p.stage === 'INITIAL' && p.status === 'ACTIVE');
      if (!initial || initial.limits.trialsRequired === 0) return null;
      if (
        protocols.some(
          (p) => p.stage === 'FINAL' && (p.status === 'ACTIVE' || p.status === 'PENDING_REVIEW'),
        )
      ) {
        return null;
      }
      const planned = await tx
        .select({ id: fuelingTrials.id })
        .from(fuelingTrials)
        .where(and(eq(fuelingTrials.protocolId, initial.id), eq(fuelingTrials.status, 'PLANNED')));
      const deadline = addDays(race.raceDate, -initial.limits.lastTrialDaysBefore);
      return planned.length === 0 || today > deadline ? race.id : null;
    });
    if (!due) return false;
    await this.queues.enqueue(
      QUEUE.raceFueling,
      'generate',
      { userId, raceId: due, stage: 'FINAL' } satisfies FuelingJob,
      { jobId: `race-fueling_${due}_FINAL` },
    );
    return true;
  }

  async nutritionActor(user: { userId: string; role: string }): Promise<Actor> {
    if (user.role !== 'PROFESSIONAL' && user.role !== 'ADMIN') {
      throw new FuelingEditError('Sem acesso ao protocolo de prova.', 403);
    }
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({ council: staff.council, active: staff.councilActive })
        .from(staff)
        .where(eq(staff.id, user.userId)),
    );
    const allowed = canActOnCase(
      {
        role: user.role,
        council:
          user.role === 'PROFESSIONAL' ? ((row?.council as Council | undefined) ?? null) : null,
        councilActive: user.role === 'PROFESSIONAL' ? (row?.active ?? false) : false,
      },
      'NUTRITION',
    );
    if (!allowed) {
      throw new FuelingEditError('Só o nutricionista (CRN) revisa o protocolo de prova.', 403);
    }
    return { staffId: user.userId };
  }

  async regenerate(protocolId: string, instruction: string, actor: Actor): Promise<void> {
    const row = await this.db.runAsSystem(async (tx) => {
      const [protocol] = await tx
        .select({
          userId: raceFuelingProtocols.userId,
          raceId: raceFuelingProtocols.raceId,
          stage: raceFuelingProtocols.stage,
          status: raceFuelingProtocols.status,
        })
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.id, protocolId));
      if (!protocol) throw new FuelingEditError('Protocolo não encontrado.', 404);
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: protocol.userId,
        action: 'race_fueling.regenerate',
        entityType: 'race_fueling_protocol',
        entityId: protocolId,
        changes: { instruction: instruction.slice(0, 500) },
      });
      return protocol;
    });
    await this.queues.enqueue(
      QUEUE.raceFueling,
      'generate',
      {
        userId: row.userId,
        raceId: row.raceId,
        stage: row.stage as FuelingProtocolStage,
        instruction,
      } satisfies FuelingJob,
      { jobId: `race-fueling_${row.raceId}_${row.stage}_${Date.now()}` },
    );
  }

  async edit(
    protocolId: string,
    protocol: FuelingProtocol,
    actor: Actor,
  ): Promise<NonNullable<RaceView['fueling']>> {
    const parsed = fuelingProtocolSchema.parse(protocol);
    return this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select()
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.id, protocolId))
        .for('update');
      if (!row) throw new FuelingEditError('Protocolo não encontrado.', 404);
      if (row.status !== 'PENDING_REVIEW' && row.status !== 'ACTIVE') {
        throw new FuelingEditError('Este protocolo não pode mais ser editado.', 409);
      }
      const violations = fuelingViolations(row.limits, row.stage as FuelingProtocolStage, parsed);
      if (violations.length > 0) {
        throw new FuelingEditError(
          violations.map((v) => `${v.path}: ${v.message}`).join('; '),
          400,
        );
      }
      const [updated] = await tx
        .update(raceFuelingProtocols)
        .set({ protocol: parsed })
        .where(eq(raceFuelingProtocols.id, protocolId))
        .returning();
      if (row.status === 'ACTIVE' && row.stage === 'INITIAL') {
        for (const plan of parsed.trials) {
          await tx
            .update(fuelingTrials)
            .set({ plan, focus: plan.focus })
            .where(
              and(
                eq(fuelingTrials.protocolId, protocolId),
                eq(fuelingTrials.stage, plan.stage),
                eq(fuelingTrials.status, 'PLANNED'),
              ),
            );
        }
      }
      await this.audit.append(tx, {
        actorId: actor.staffId,
        userId: row.userId,
        action: 'race_fueling.edit',
        entityType: 'race_fueling_protocol',
        entityId: protocolId,
        changes: { before: row.protocol.targets, after: parsed.targets },
      });
      if (!updated) throw new FuelingEditError('Falha ao salvar o protocolo.', 500);
      return protocolView(updated);
    });
  }

  async byCase(exceptionCaseId: string) {
    return this.db.runAsSystem(async (tx) => {
      const [row] = await tx
        .select()
        .from(raceFuelingProtocols)
        .where(eq(raceFuelingProtocols.exceptionCaseId, exceptionCaseId));
      if (!row) return null;
      const [race] = await tx
        .select({ details: studentRaces.details, assessment: studentRaces.assessment })
        .from(studentRaces)
        .where(eq(studentRaces.id, row.raceId));
      const trials = await tx
        .select()
        .from(fuelingTrials)
        .where(eq(fuelingTrials.raceId, row.raceId))
        .orderBy(asc(fuelingTrials.createdAt), asc(fuelingTrials.stage));
      return {
        protocol: protocolView(row),
        race: race?.details ?? null,
        assessment: race?.assessment ?? null,
        trials: trials.map((t) => ({
          id: t.id,
          stage: t.stage,
          focus: t.focus,
          status: t.status,
          scheduledOn: t.scheduledOn,
          plan: t.plan,
          feedback: t.feedback,
          adjustment: t.adjustment,
        })),
      };
    });
  }

  async renderPdf(userId: string) {
    const [row] = await this.db.runAsSystem((tx) =>
      tx
        .select({
          protocol: raceFuelingProtocols.protocol,
          stage: raceFuelingProtocols.stage,
          limits: raceFuelingProtocols.limits,
          details: studentRaces.details,
          name: users.name,
        })
        .from(raceFuelingProtocols)
        .innerJoin(studentRaces, eq(studentRaces.id, raceFuelingProtocols.raceId))
        .innerJoin(users, eq(users.id, raceFuelingProtocols.userId))
        .where(
          and(
            eq(raceFuelingProtocols.userId, userId),
            eq(raceFuelingProtocols.status, 'ACTIVE'),
            eq(studentRaces.status, 'ACTIVE'),
          ),
        )
        .orderBy(desc(raceFuelingProtocols.stage), desc(raceFuelingProtocols.version))
        .limit(1),
    );
    if (!row) return null;
    return {
      buffer: await raceFuelingPdf({
        details: row.details,
        protocol: row.protocol,
        stage: row.stage as FuelingProtocolStage,
        studentName: row.name?.trim() || null,
        expectedMinutes: row.limits.expectedMinutes,
      }),
      fileName: raceFuelingPdfFileName(row.details.name),
    };
  }

  private async send(userId: string, dedupeId: string, text: string): Promise<void> {
    await this.queues.enqueue(
      QUEUE.whatsappOutbound,
      'race',
      { userId, type: 'CONVERSATION_MESSAGE', dedupeId, text } satisfies WhatsappOutboundJob,
      { jobId: dedupeId },
    );
  }

  private async todayOf(userId: string, now: Date): Promise<string> {
    const [user] = await this.db.runAsUser(userId, 'USER', (tx) =>
      tx.select({ tz: users.timezone }).from(users).where(eq(users.id, userId)),
    );
    return todayIn(user?.tz ?? null, now);
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }

  private awaitingKey(userId: string): string {
    return this.keys.forUser(userId, 'races', 'awaiting-feedback');
  }
}

export class FuelingEditError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 403 | 404 | 409 | 500,
  ) {
    super(message);
  }
}

export function sessionFits(
  plan: FuelingTrialPlan,
  content: { modality: string; kind?: string },
  minutes: number,
): boolean {
  const kind = 'kind' in content ? content.kind : undefined;
  if (plan.session === 'QUALITY') {
    return (
      (content.modality === 'RUNNING' && QUALITY_KINDS.includes(kind ?? '')) ||
      content.modality === 'HYROX'
    );
  }
  if (content.modality === 'RUNNING' && kind === 'LONG') return true;
  return (
    (content.modality === 'RUNNING' || content.modality === 'HYROX') &&
    minutes >= LONG_SESSION_MINUTES &&
    kind !== 'RECOVERY'
  );
}

function trialSummary(
  plan: FuelingTrialPlan,
  feedback: FuelingFeedback | null,
  adjustment: string | null,
): string {
  if (!feedback) return `${plan.focus}: sem retorno.`;
  return [
    `${plan.focus}: ${plan.carbGPerHour} g/h, ${plan.fluidMlPerHour} ml/h${plan.ergogenic ? `, ${plan.ergogenic}` : ''}.`,
    `Seguiu: ${feedback.followedPlan}; estômago ${feedback.giDistress}/10${feedback.symptoms.length > 0 ? ` (${feedback.symptoms.join(', ')})` : ''}; energia no fim ${feedback.energyLate}/5${feedback.muscleCramps ? '; câimbra' : ''}.`,
    adjustment ?? '',
  ]
    .join(' ')
    .slice(0, 400);
}
