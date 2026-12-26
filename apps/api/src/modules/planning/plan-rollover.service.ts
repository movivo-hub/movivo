import { Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';

import { planSessions, scheduledSessions, trainingPlans } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { StudentStateReader } from '../student-state/student-state.reader';
import { recoveryDose } from './calc/params';
import { horizonWeeks, weekAdjustment, weekIndexOf } from './calc/rollover';
import { scheduleContextOf } from './inputs';
import { PLAN_STATE_SLICES, todayIn } from './plan-generation.service';
import { scheduleWeek } from './plan-publisher.service';
import { trainedAround } from './plan-start';
import { parseStateView } from './state-view';

@Injectable()
export class PlanRolloverService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly stateReader: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly events: DomainEventRecorder,
  ) {}

  async ensureHorizon(
    userId: string,
    now: Date = new Date(),
  ): Promise<{ scheduled: number; weeks: number }> {
    const state = await this.stateReader.read(userId, PLAN_STATE_SLICES, now);
    const view = parseStateView(state.slices as Record<string, unknown>);
    const timezone = (state.slices.identity as { timezone?: string | null } | undefined)?.timezone;
    const today = todayIn(timezone ?? null, now);
    const [hybrid, running, strength] = await Promise.all([
      this.methodology.publishedOf('HYBRID'),
      this.methodology.publishedOf('RUNNING'),
      this.methodology.publishedOf('STRENGTH'),
    ]);
    const dose = recoveryDose(strength?.parameters);
    const schedule = scheduleContextOf(view, hybrid?.parameters, running?.parameters);

    return this.db.runAsSystem(async (tx) => {
      const [plan] = await tx
        .select({
          id: trainingPlans.id,
          startsOn: trainingPlans.startsOn,
          structure: trainingPlans.structure,
        })
        .from(trainingPlans)
        .where(and(eq(trainingPlans.userId, userId), eq(trainingPlans.status, 'ACTIVE')));
      if (!plan) return { scheduled: 0, weeks: 0 };

      const models = await tx
        .select({ id: planSessions.id, key: planSessions.key })
        .from(planSessions)
        .where(eq(planSessions.planId, plan.id));
      const idByKey = new Map(models.map((row) => [row.key, row.id]));
      const sessionByKey = new Map(plan.structure.sessions.map((s) => [s.key, s]));

      let scheduled = 0;
      let weeks = 0;
      const from = plan.startsOn > today ? plan.startsOn : today;
      for (const [index, weekStart] of horizonWeeks(from).entries()) {
        const existing = await tx
          .select({ id: scheduledSessions.id })
          .from(scheduledSessions)
          .where(
            and(
              eq(scheduledSessions.userId, userId),
              eq(scheduledSessions.planId, plan.id),
              eq(scheduledSessions.weekStart, weekStart),
            ),
          )
          .limit(1);
        if (existing.length > 0) continue;
        const week = scheduleWeek(
          plan.structure,
          schedule,
          weekStart,
          index === 0 ? from : weekStart,
          index === 0 ? await trainedAround(tx, userId, { weekStart, today, from }) : [],
        );
        const weekIndex = weekIndexOf(plan.startsOn, weekStart);
        const rows = week.assignments.flatMap((assignment) => {
          const planSessionId = idByKey.get(assignment.planSessionKey);
          if (!planSessionId) return [];
          const session = sessionByKey.get(assignment.planSessionKey);
          const adjustment =
            session && weekAdjustment(session, plan.structure.phases, weekIndex, dose);
          return [
            {
              userId,
              planId: plan.id,
              planSessionId,
              weekStart,
              occurrence: assignment.occurrence,
              scheduledOn: assignment.date,
              slot: assignment.slot,
              changeSource: 'PLANNER' as const,
              decisionId: null,
              ...(adjustment ? { adjustment } : {}),
            },
          ];
        });
        if (rows.length === 0) continue;
        await tx.insert(scheduledSessions).values(rows);
        scheduled += rows.length;
        weeks += 1;
      }
      if (scheduled > 0) {
        await this.events.record(tx, {
          userId,
          type: 'SessionScheduled',
          payload: { planId: plan.id, count: scheduled, weeks, source: 'ROLLOVER' },
        });
      }
      return { scheduled, weeks };
    });
  }
}
