import { Injectable } from '@nestjs/common';
import { and, desc, eq, gte, inArray, ne } from 'drizzle-orm';

import type {
  DaySlot,
  GoalStrategy,
  NutritionPlanStructure,
  PlanSession,
  SessionAdjustment,
  TrainingPlanStructure,
  Weekday,
  AvailabilityWindow,
} from '@movivo/shared';

import {
  goalMilestones,
  goalTasks,
  nutritionPlans,
  planSessions,
  scheduledSessions,
  studentGoals,
  trainingPlans,
  users,
} from '../../core/database/schema';
import type { TenantTransaction } from '../../core/database/tenant-database.service';
import { studentNow } from '../../core/time/student-clock';
import { DomainEventRecorder } from '../domain-events/domain-event-recorder';
import { occurrencesOf, windowsByWeekday } from './calc/plan-check';
import { nextDeliveredVersion, nextPlanVersion } from './plan-versions';
import { sessionLoad } from './calc/load';
import { recoveryDose, type HybridRules } from './calc/params';
import { weekAdjustment, weekIndexOf } from './calc/rollover';
import {
  addDays,
  mondayOf,
  planWeek,
  type WeekOccurrence,
  type WeekPlan,
} from './calc/week-planner';
import type { TrainingWeek } from './calc/session-energy';
import { planStartOn, trainedAround } from './plan-start';
import type { StrategyOutput } from './tasks/strategy';

const WEEKS_TO_SCHEDULE = 2;

export interface ScheduleContext {
  windows: readonly AvailabilityWindow[];
  rules: HybridRules;
  minEasyDaysBetweenIntense: number;
  externalFixedDays: Readonly<Record<string, readonly Weekday[]>>;
}

export function scheduleWeek(
  plan: TrainingWeek,
  schedule: ScheduleContext,
  weekStart: string,
  notBefore: string,
  trained: readonly WeekOccurrence[] = [],
): WeekPlan {
  return planWeek({
    weekStart,
    notBefore,
    windows: windowsByWeekday(schedule.windows),
    occurrences: [
      ...trained,
      ...occurrencesOf(plan.sessions, schedule.externalFixedDays, weekStart),
    ],
    rules: schedule.rules,
    minEasyDaysBetweenIntense: schedule.minEasyDaysBetweenIntense,
    modalities: plan.sessions.map((s) => s.content.modality),
    combinations: plan.combinations,
    proportional: true,
  });
}

const WEEK_ORDER: readonly Weekday[] = ['MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT', 'SUN'];

export interface BaseWeek {
  sessions: { weekday: Weekday; slot: DaySlot; planSessionKey: string; occurrence: number }[];
  dropped: { planSessionKey: string; occurrence: number; reason: string }[];
}

export function baseWeekOf(
  plan: TrainingWeek,
  schedule: ScheduleContext,
  weekStart: string,
): BaseWeek {
  const week = scheduleWeek(plan, schedule, weekStart, weekStart);
  const offset = (date: string) =>
    Math.round(
      (Date.parse(`${date}T00:00:00Z`) - Date.parse(`${weekStart}T00:00:00Z`)) / 86_400_000,
    );
  return {
    sessions: week.assignments
      .map((a) => ({
        weekday: WEEK_ORDER[offset(a.date)] ?? 'MON',
        slot: a.slot,
        planSessionKey: a.planSessionKey,
        occurrence: a.occurrence,
      }))
      .sort((a, b) => WEEK_ORDER.indexOf(a.weekday) - WEEK_ORDER.indexOf(b.weekday)),
    dropped: week.dropped.map((d) => ({
      planSessionKey: d.planSessionKey,
      occurrence: d.occurrence,
      reason: d.reason,
    })),
  };
}

export async function insertPlanSessions(
  tx: TenantTransaction,
  userId: string,
  planId: string,
  sessions: readonly PlanSession[],
): Promise<void> {
  await tx.insert(planSessions).values(
    sessions.map((session) => ({
      userId,
      planId,
      key: session.key,
      modality: session.content.modality,
      title: session.title,
      priority: session.priority,
      weeklyFrequency: session.weeklyFrequency,
      estimatedMinutes: session.estimatedMinutes,
      estimatedLoad: sessionLoad(session),
      content: session.content,
    })),
  );
}

export async function goalStrategyOf(
  tx: TenantTransaction,
  userId: string,
  goalId: string,
): Promise<GoalStrategy | null> {
  const [goal] = await tx
    .select({ strategy: studentGoals.strategy })
    .from(studentGoals)
    .where(and(eq(studentGoals.id, goalId), eq(studentGoals.userId, userId)));
  return goal?.strategy ?? null;
}

export async function latestTrainingWeek(
  tx: TenantTransaction,
  userId: string,
): Promise<TrainingWeek> {
  const [plan] = await tx
    .select({ structure: trainingPlans.structure })
    .from(trainingPlans)
    .where(
      and(eq(trainingPlans.userId, userId), inArray(trainingPlans.status, ['ACTIVE', 'DRAFT'])),
    )
    .orderBy(desc(trainingPlans.version))
    .limit(1);
  return plan?.structure ?? { sessions: [] };
}

export async function learnedEnergyOf(tx: TenantTransaction, userId: string): Promise<number> {
  const [plan] = await tx
    .select({ structure: nutritionPlans.structure })
    .from(nutritionPlans)
    .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
  return plan?.structure.energyAdjustmentKcal ?? 0;
}

@Injectable()
export class PlanPublisher {
  constructor(private readonly events: DomainEventRecorder) {}

  async saveStrategy(
    tx: TenantTransaction,
    input: {
      userId: string;
      goalId: string;
      decisionId: string;
      strategy: StrategyOutput;
      today: string;
    },
  ): Promise<void> {
    const { userId, goalId, decisionId, strategy, today } = input;
    await tx
      .update(studentGoals)
      .set({
        strategy: { ...strategy.strategy, studentMessage: strategy.studentMessage },
        strategyDecisionId: decisionId,
        reviewOn: addDays(today, strategy.strategy.reviewAfterWeeks * 7),
      })
      .where(and(eq(studentGoals.id, goalId), eq(studentGoals.userId, userId)));

    await tx.delete(goalMilestones).where(eq(goalMilestones.goalId, goalId));
    await tx.delete(goalTasks).where(eq(goalTasks.goalId, goalId));
    await tx.insert(goalMilestones).values(
      strategy.milestones.map((milestone, index) => ({
        userId,
        goalId,
        ordinal: index + 1,
        milestone,
        dueOn: addDays(today, milestone.dueInWeeks * 7),
      })),
    );
    const weekStart = mondayOf(today);
    await tx.insert(goalTasks).values(
      strategy.tasks.map((task) => ({
        userId,
        goalId,
        kind: task.kind,
        title: task.title,
        windowStart: task.cadence === 'WEEKLY' ? weekStart : today,
        windowEnd:
          task.cadence === 'WEEKLY'
            ? addDays(weekStart, 6)
            : task.cadence === 'DAILY'
              ? today
              : addDays(today, 14),
        target: task.target,
      })),
    );
    await this.events.record(tx, {
      userId,
      type: 'StrategyDefined',
      payload: { goalId, energyStrategy: strategy.strategy.energyStrategy },
    });
  }

  nextVersion(tx: TenantTransaction, userId: string, kind: 'training' | 'nutrition') {
    return nextPlanVersion(tx, userId, kind);
  }

  async createTrainingDraft(
    tx: TenantTransaction,
    input: {
      userId: string;
      goalId: string;
      structure: TrainingPlanStructure;
      startsOn: string;
      methodologyVersions: Record<string, number>;
    },
  ): Promise<{ planId: string; version: number }> {
    const version = await this.nextVersion(tx, input.userId, 'training');
    const [plan] = await tx
      .insert(trainingPlans)
      .values({
        userId: input.userId,
        version,
        status: 'DRAFT',
        goalId: input.goalId,
        structure: input.structure,
        startsOn: input.startsOn,
        methodologyVersions: input.methodologyVersions,
      })
      .returning({ id: trainingPlans.id });
    if (!plan) throw new Error('falha ao gravar o plano de treino');
    await insertPlanSessions(tx, input.userId, plan.id, input.structure.sessions);
    return { planId: plan.id, version };
  }

  async activateTraining(
    tx: TenantTransaction,
    input: {
      userId: string;
      planId: string;
      structure: TrainingPlanStructure;
      now: Date;
      schedule: ScheduleContext;
      decisionId: string | null;
    },
  ): Promise<{ scheduled: number; dropped: number }> {
    const { userId, planId } = input;
    const superseded = await tx
      .update(trainingPlans)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(
          eq(trainingPlans.userId, userId),
          eq(trainingPlans.status, 'ACTIVE'),
          ne(trainingPlans.id, planId),
        ),
      )
      .returning({ id: trainingPlans.id });
    const [student] = await tx
      .select({ timezone: users.timezone })
      .from(users)
      .where(eq(users.id, userId));
    const clock = studentNow(input.now, student?.timezone);
    const startsOn = planStartOn(clock, superseded.length > 0);
    for (const old of superseded) {
      await tx
        .delete(scheduledSessions)
        .where(
          and(
            eq(scheduledSessions.planId, old.id),
            eq(scheduledSessions.status, 'PLANNED'),
            gte(scheduledSessions.scheduledOn, startsOn),
          ),
        );
    }
    const deliveredVersion = await nextDeliveredVersion(tx, userId, 'training');
    const [plan] = await tx
      .update(trainingPlans)
      .set({ status: 'ACTIVE', startsOn, publishedAt: new Date(), deliveredVersion })
      .where(and(eq(trainingPlans.id, planId), eq(trainingPlans.userId, userId)))
      .returning({ version: trainingPlans.version });
    if (!plan) throw new Error('plano de treino não encontrado');

    const rows = await tx
      .select({ id: planSessions.id, key: planSessions.key })
      .from(planSessions)
      .where(eq(planSessions.planId, planId));
    const idByKey = new Map(rows.map((r) => [r.key, r.id]));

    let scheduled = 0;
    let dropped = 0;
    const firstMonday = mondayOf(startsOn);
    const trained = await trainedAround(tx, userId, {
      weekStart: firstMonday,
      today: clock.data,
      from: startsOn,
    });
    for (let week = 0; week < WEEKS_TO_SCHEDULE; week += 1) {
      const weekStart = addDays(firstMonday, week * 7);
      const planWeek = weekIndexOf(startsOn, weekStart);
      const result = scheduleWeek(
        input.structure,
        input.schedule,
        weekStart,
        week === 0 ? startsOn : weekStart,
        week === 0 ? trained : [],
      );
      dropped += result.dropped.length;
      if (result.assignments.length > 0) {
        await tx.insert(scheduledSessions).values(
          result.assignments.map((assignment) => ({
            userId,
            planId,
            planSessionId: idByKey.get(assignment.planSessionKey) as string,
            weekStart,
            occurrence: assignment.occurrence,
            scheduledOn: assignment.date,
            slot: assignment.slot,
            changeSource: 'PLANNER' as const,
            decisionId: input.decisionId,
            ...adjustmentOf(input.structure, assignment.planSessionKey, planWeek),
          })),
        );
        scheduled += result.assignments.length;
      }
    }
    await this.events.record(tx, {
      userId,
      type: 'PlanVersionPublished',
      payload: { planId, version: plan.version, modalities: modalitiesOf(input.structure) },
    });
    await this.events.record(tx, {
      userId,
      type: 'SessionScheduled',
      payload: { planId, count: scheduled, weeks: WEEKS_TO_SCHEDULE },
    });
    return { scheduled, dropped };
  }

  async createNutritionDraft(
    tx: TenantTransaction,
    input: {
      userId: string;
      goalId: string;
      structure: NutritionPlanStructure;
      startsOn: string;
      methodologyVersions: Record<string, number>;
    },
  ): Promise<{ planId: string; version: number }> {
    const version = await this.nextVersion(tx, input.userId, 'nutrition');
    const [plan] = await tx
      .insert(nutritionPlans)
      .values({
        userId: input.userId,
        version,
        status: 'DRAFT',
        goalId: input.goalId,
        structure: input.structure,
        startsOn: input.startsOn,
        methodologyVersions: input.methodologyVersions,
      })
      .returning({ id: nutritionPlans.id });
    if (!plan) throw new Error('falha ao gravar o plano de nutrição');
    return { planId: plan.id, version };
  }

  async activateNutrition(
    tx: TenantTransaction,
    input: { userId: string; planId: string },
  ): Promise<void> {
    await tx
      .update(nutritionPlans)
      .set({ status: 'SUPERSEDED' })
      .where(
        and(
          eq(nutritionPlans.userId, input.userId),
          eq(nutritionPlans.status, 'ACTIVE'),
          ne(nutritionPlans.id, input.planId),
        ),
      );
    const deliveredVersion = await nextDeliveredVersion(tx, input.userId, 'nutrition');
    const [plan] = await tx
      .update(nutritionPlans)
      .set({ status: 'ACTIVE', publishedAt: new Date(), deliveredVersion })
      .where(and(eq(nutritionPlans.id, input.planId), eq(nutritionPlans.userId, input.userId)))
      .returning({ version: nutritionPlans.version });
    if (!plan) throw new Error('plano de nutrição não encontrado');
    await this.events.record(tx, {
      userId: input.userId,
      type: 'NutritionPlanPublished',
      payload: { planId: input.planId, version: plan.version },
    });
  }
}

function adjustmentOf(
  { sessions, phases }: TrainingPlanStructure,
  key: string,
  weekIndex: number,
): { adjustment?: SessionAdjustment } {
  const session = sessions.find((s) => s.key === key);
  const adjustment = session && weekAdjustment(session, phases, weekIndex, recoveryDose(undefined));
  return adjustment ? { adjustment } : {};
}

function modalitiesOf(structure: TrainingPlanStructure): string {
  return [...new Set(structure.sessions.map((s) => s.content.modality))].join(',');
}
