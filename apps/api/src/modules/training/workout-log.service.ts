import { Injectable } from '@nestjs/common';
import { and, asc, eq, exists, gte, inArray, lt, or, type SQL } from 'drizzle-orm';

import type { EnduranceMetrics } from '@movivo/shared';

import {
  executionMetrics,
  executionSets,
  planSessions,
  scheduledSessions,
  sessionExecutions,
  users,
} from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { OutboxRelay } from '../domain-events/outbox-relay';
import { addDays, mondayOf } from '../planning/calc/week-planner';
import { todayIn } from '../planning/plan-generation.service';
import { adjustedSession } from './session-adjustment';
import { readWorkEvidence } from './work-evidence';
import {
  CHAT_SOURCES,
  chatSource,
  displacedBy,
  FINISHED,
  forgottenStatus,
  isAnotherWorkout,
  isOpen,
  pickPlanned,
  trainedLoad,
  trainedMetrics,
  type LoggedWorkout,
  type WorkoutReport,
} from './workout-log';

const SAID_CHARS = 1_000;

type ExecutionRow = typeof sessionExecutions.$inferSelect;
type PlannedRow = Awaited<ReturnType<typeof sessionsWhere>>[number];
type FinalStatus = 'COMPLETED' | 'PARTIAL';
type TrainedRow = ExecutionRow & { metrics: EnduranceMetrics | null };

export interface StudentClock {
  now: Date;
  today: string;
}

function sessionsWhere(tx: TenantTransaction, userId: string, condition: SQL) {
  return tx
    .select({
      id: scheduledSessions.id,
      scheduledOn: scheduledSessions.scheduledOn,
      status: scheduledSessions.status,
      adjustment: scheduledSessions.adjustment,
      planSessionId: planSessions.id,
      title: planSessions.title,
      modality: planSessions.modality,
      content: planSessions.content,
      minutes: planSessions.estimatedMinutes,
      load: planSessions.estimatedLoad,
      execution: sessionExecutions,
    })
    .from(scheduledSessions)
    .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
    .leftJoin(sessionExecutions, eq(sessionExecutions.scheduledSessionId, scheduledSessions.id))
    .where(and(eq(scheduledSessions.userId, userId), condition))
    .orderBy(asc(scheduledSessions.createdAt));
}

const sessionsOn = (tx: TenantTransaction, userId: string, day: string) =>
  sessionsWhere(tx, userId, eq(scheduledSessions.scheduledOn, day));

const loggedOf = (
  row: TrainedRow,
  title: string | null,
  rest: Partial<LoggedWorkout> = {},
): LoggedWorkout => ({
  title,
  performedOn: row.performedOn,
  partial: row.status === 'PARTIAL',
  minutes: row.durationMinutes,
  rpe: row.rpe,
  metrics: row.metrics,
  known: false,
  moved: null,
  stillPlanned: null,
  ...rest,
});

@Injectable()
export class WorkoutLogService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly events: DomainEventRecorder,
    private readonly outbox: OutboxRelay,
  ) {}

  async record(
    userId: string,
    report: WorkoutReport,
    clock: StudentClock,
  ): Promise<LoggedWorkout | null> {
    const logged = await this.db.runAsUser(userId, 'USER', (tx) =>
      report.plannedOn
        ? this.recordPlanned(tx, userId, report, report.plannedOn, clock)
        : this.recordOwn(tx, userId, report, clock),
    );
    if (logged) await this.outbox.flushSoon();
    return logged;
  }

  async closeForgotten(now: Date = new Date()): Promise<number> {
    const forgotten = (await this.db.runAsSystem((tx) => this.openWithWork(tx, now))).filter(
      (row) => row.performedOn < todayIn(row.timezone, now),
    );
    for (const { userId, id } of forgotten) {
      await this.db.runAsUser(userId, 'USER', (tx) => this.closeOne(tx, userId, id, now));
    }
    if (forgotten.length > 0) await this.outbox.flushSoon();
    return forgotten.length;
  }

  async remove(userId: string, executionId: string): Promise<boolean> {
    return this.db.runAsSystem(async (tx) => {
      const [removed] = await tx
        .delete(sessionExecutions)
        .where(
          and(
            eq(sessionExecutions.id, executionId),
            eq(sessionExecutions.userId, userId),
            inArray(sessionExecutions.source, [...CHAT_SOURCES]),
          ),
        )
        .returning({ scheduledSessionId: sessionExecutions.scheduledSessionId });
      if (removed?.scheduledSessionId) {
        await tx
          .update(scheduledSessions)
          .set({ status: 'PLANNED' })
          .where(eq(scheduledSessions.id, removed.scheduledSessionId));
      }
      return Boolean(removed);
    });
  }

  private async recordPlanned(
    tx: TenantTransaction,
    userId: string,
    report: WorkoutReport,
    plannedOn: string,
    clock: StudentClock,
  ): Promise<LoggedWorkout | null> {
    const session = pickPlanned(await sessionsOn(tx, userId, plannedOn), report.modality);
    if (!session) return null;
    if (session.execution && !isOpen(session)) {
      const known = await this.complete(tx, session.execution, session, report);
      return known && loggedOf(known, session.title, { known: true });
    }
    const saved = await this.save(tx, userId, session.execution, session, report, clock);
    const moved = await this.settleAgenda(tx, userId, session, saved, clock.today);
    return loggedOf(saved, session.title, { moved });
  }

  private async recordOwn(
    tx: TenantTransaction,
    userId: string,
    report: WorkoutReport,
    clock: StudentClock,
  ): Promise<LoggedWorkout> {
    const sameDay = await tx
      .select()
      .from(sessionExecutions)
      .where(
        and(
          eq(sessionExecutions.userId, userId),
          eq(sessionExecutions.performedOn, report.performedOn),
          eq(sessionExecutions.modality, report.modality),
          inArray(sessionExecutions.status, [...FINISHED]),
        ),
      );
    for (const execution of sameDay) {
      const known = await this.complete(tx, execution, null, report);
      if (known) return loggedOf(known, null, { known: true });
    }
    const saved = await this.save(tx, userId, null, null, report, clock);
    const waiting = (await sessionsOn(tx, userId, report.performedOn)).find(
      (session) => session.status === 'PLANNED' && isOpen(session),
    );
    return loggedOf(saved, null, { stillPlanned: waiting?.title ?? null });
  }

  private async complete(
    tx: TenantTransaction,
    before: ExecutionRow,
    session: PlannedRow | null,
    report: WorkoutReport,
  ): Promise<TrainedRow | null> {
    const { metrics: saved } = await readWorkEvidence(tx, before.id);
    if (isAnotherWorkout(saved, report)) return null;
    if (report.rpe === null && report.minutes === null && !report.metrics) {
      return { ...before, metrics: saved };
    }
    const metrics = trainedMetrics(saved, report);
    if (metrics !== saved) await this.saveMetrics(tx, before, metrics);
    const rpe = report.rpe ?? before.rpe;
    const minutes = report.minutes ?? before.durationMinutes;
    const planned = session && adjustedSession(session, session.adjustment);
    const load = trainedLoad({ rpe, minutes }, planned, before.status === 'PARTIAL');
    const changes = { rpe, durationMinutes: minutes, load: load ?? before.load };
    await tx.update(sessionExecutions).set(changes).where(eq(sessionExecutions.id, before.id));
    return { ...before, ...changes, metrics };
  }

  private async save(
    tx: TenantTransaction,
    userId: string,
    opened: ExecutionRow | null,
    session: PlannedRow | null,
    report: WorkoutReport,
    { now, today }: StudentClock,
  ): Promise<TrainedRow> {
    const evidence = opened && (await readWorkEvidence(tx, opened.id));
    const effort = {
      rpe: report.rpe ?? opened?.rpe ?? null,
      minutes: report.minutes ?? opened?.durationMinutes ?? evidence?.minutes ?? null,
    };
    const planned = session && adjustedSession(session, session.adjustment);
    const values = {
      performedOn: report.performedOn,
      status: report.partial ? 'PARTIAL' : 'COMPLETED',
      rpe: effort.rpe,
      durationMinutes: effort.minutes,
      load: trainedLoad(effort, planned, report.partial),
      feedback: report.said.slice(0, SAID_CHARS) || null,
      finishedAt: now,
    };
    if (opened) {
      await tx.update(sessionExecutions).set(values).where(eq(sessionExecutions.id, opened.id));
    }
    const [row] = opened
      ? [{ ...opened, ...values }]
      : await tx
          .insert(sessionExecutions)
          .values({
            ...values,
            userId,
            scheduledSessionId: session?.id ?? null,
            planSessionId: session?.planSessionId ?? null,
            modality: report.modality,
            source: chatSource(report),
            startedAt: now,
            loggedLate: report.performedOn < today,
          })
          .returning();
    if (!row) throw new Error('falha ao registrar o treino contado na conversa');
    const metrics = trainedMetrics(evidence?.metrics ?? null, report);
    await this.saveMetrics(tx, row, metrics);
    const measured = Boolean(
      report.printed || evidence?.metrics || (evidence && evidence.setsDone > 0),
    );
    await this.announce(tx, row, !measured);
    return { ...row, metrics };
  }

  private async saveMetrics(
    tx: TenantTransaction,
    { id: executionId, userId }: Pick<ExecutionRow, 'id' | 'userId'>,
    metrics: EnduranceMetrics | null,
  ): Promise<void> {
    if (!metrics) return;
    await tx
      .insert(executionMetrics)
      .values({ userId, executionId, metrics, confirmed: true })
      .onConflictDoUpdate({
        target: executionMetrics.executionId,
        set: { metrics, confirmed: true },
      });
  }

  private async settleAgenda(
    tx: TenantTransaction,
    userId: string,
    session: PlannedRow,
    { performedOn, status }: ExecutionRow,
    today: string,
  ): Promise<LoggedWorkout['moved']> {
    const sameWeek = mondayOf(performedOn) === mondayOf(session.scheduledOn);
    const date = sameWeek ? performedOn : session.scheduledOn;
    const freed = date !== session.scheduledOn && session.scheduledOn >= today;
    const displaced = freed
      ? displacedBy(await sessionsOn(tx, userId, performedOn), session.id)
      : null;
    await this.settle(tx, session.id, status as FinalStatus, date);
    if (!displaced) return null;
    await tx
      .update(scheduledSessions)
      .set({ status: 'PLANNED', scheduledOn: session.scheduledOn, changeSource: 'STUDENT' })
      .where(eq(scheduledSessions.id, displaced.id));
    return { title: displaced.title, to: session.scheduledOn };
  }

  private async settle(
    tx: TenantTransaction,
    scheduledSessionId: string,
    status: FinalStatus,
    scheduledOn: string,
  ): Promise<void> {
    await tx
      .update(scheduledSessions)
      .set({ status: status === 'PARTIAL' ? 'PARTIAL' : 'DONE', scheduledOn })
      .where(eq(scheduledSessions.id, scheduledSessionId));
  }

  private openWithWork(tx: TenantTransaction, now: Date) {
    const workingSets = tx
      .select({ id: executionSets.id })
      .from(executionSets)
      .where(
        and(
          eq(executionSets.executionId, sessionExecutions.id),
          eq(executionSets.completed, true),
          gte(executionSets.setNumber, 1),
        ),
      );
    const metrics = tx
      .select({ id: executionMetrics.id })
      .from(executionMetrics)
      .where(eq(executionMetrics.executionId, sessionExecutions.id));
    return tx
      .select({
        id: sessionExecutions.id,
        userId: sessionExecutions.userId,
        performedOn: sessionExecutions.performedOn,
        timezone: users.timezone,
      })
      .from(sessionExecutions)
      .innerJoin(users, eq(users.id, sessionExecutions.userId))
      .where(
        and(
          eq(sessionExecutions.status, 'IN_PROGRESS'),
          lt(sessionExecutions.performedOn, addDays(now.toISOString().slice(0, 10), 1)),
          or(exists(workingSets), exists(metrics)),
        ),
      );
  }

  private async closeOne(
    tx: TenantTransaction,
    userId: string,
    executionId: string,
    now: Date,
  ): Promise<void> {
    const [execution] = await tx
      .select()
      .from(sessionExecutions)
      .where(
        and(eq(sessionExecutions.id, executionId), eq(sessionExecutions.status, 'IN_PROGRESS')),
      )
      .for('update');
    if (!execution) return;
    const [session] = execution.scheduledSessionId
      ? await sessionsWhere(tx, userId, eq(scheduledSessions.id, execution.scheduledSessionId))
      : [];
    const planned = session ? adjustedSession(session, session.adjustment) : null;
    const evidence = await readWorkEvidence(tx, executionId);
    const status = forgottenStatus(evidence, planned);
    const effort = { rpe: execution.rpe, minutes: evidence.minutes };
    const changes = {
      status,
      durationMinutes: effort.minutes,
      load: trainedLoad(effort, planned, status === 'PARTIAL'),
      finishedAt: now,
    };
    await tx.update(sessionExecutions).set(changes).where(eq(sessionExecutions.id, executionId));
    if (session) await this.settle(tx, session.id, status, session.scheduledOn);
    await this.announce(tx, { ...execution, ...changes }, true);
  }

  private async announce(
    tx: TenantTransaction,
    execution: ExecutionRow,
    quiet: boolean,
  ): Promise<void> {
    await this.events.record(tx, {
      userId: execution.userId,
      type: 'SessionExecuted',
      payload: {
        executionId: execution.id,
        modality: execution.modality,
        status: execution.status,
        load: execution.load,
        painCount: 0,
        maxPain: 0,
        quiet,
      },
    });
  }
}
