import { Inject, Injectable } from '@nestjs/common';
import { and, eq, gte } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import {
  MEAL_SLOT_LABELS,
  personaOf,
  type DailyTargets,
  type MealSlot,
  type NutritionPlanStructure,
} from '@movivo/shared';

import type { AgentContextSources } from '../../core/agents/agent-context';
import { AgentRunner, AgentTaskError } from '../../core/agents/agent-runner';
import { dailyCheckIns, foodLogs, nutritionPlans } from '../../core/database/schema';
import {
  TenantDatabase,
  type TenantTransaction,
} from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { ConversationStore } from '../conversation/conversation-store';
import { FoodChatService } from '../conversation/food-chat.service';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { PublishedMethodologyReader } from '../methodology/published-methodology.reader';
import { dayReading } from '../nutrition/day-reading';
import {
  dayIsClosable,
  dayTotals,
  daySummaryBlock,
  missingSlots,
  SUMMARY_DEADLINE,
  SUMMARY_EARLIEST,
  toMinutes,
  trackedSlots,
  type LoggedMeal,
} from '../nutrition/meal-routine';
import { menuKcal } from '../planning/calc/menu';
import { addDays } from '../planning/calc/week-planner';
import { StudentStateReader } from '../student-state/student-state.reader';
import { loadEligibleStudents, localParts } from '../training/eligibility';
import { trainingDatesOf } from '../training/training-day';
import { AgentMessenger } from './agent-messenger';
import { dayReviewTask, type DayReviewInput } from './meal-routine-tasks';
import { loadRaceDays, targetsForDay, type RaceDay } from '../races/race-day';

const DAY_TTL_SECONDS = 36 * 3_600;
const HISTORY_DAYS = 14;

export type MealRoutineResult =
  { status: 'SENT'; kind: 'DAY_SUMMARY' | 'MEAL_ASSUMED' } | { status: 'SKIPPED'; reason: string };

interface DayData {
  structure: NutritionPlanStructure;
  planStartsOn: string;
  logs: Array<LoggedMeal & { loggedOn: string; unmatchedItems: number }>;
  dayType: 'TRAINING' | 'REST';
  waterMl: number | null;
  raceDay: RaceDay | null;
}

@Injectable()
export class MealRoutineService {
  constructor(
    private readonly db: TenantDatabase,
    private readonly queues: QueueManager,
    private readonly runner: AgentRunner,
    private readonly state: StudentStateReader,
    private readonly methodology: PublishedMethodologyReader,
    private readonly store: ConversationStore,
    private readonly messenger: AgentMessenger,
    private readonly foodChat: FoodChatService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(MealRoutineService.name);
  }

  async scan(now: Date = new Date()) {
    const eligible = await loadEligibleStudents(this.db);
    let queued = 0;
    for (const student of eligible) {
      const local = localParts(now, student.timezone);
      if (!local) continue;
      const jobs: Array<{ job: FollowUpJob; id: string }> = [];
      const minutes = toMinutes(local.time);
      if (
        minutes >= toMinutes(SUMMARY_EARLIEST) &&
        minutes <= toMinutes(SUMMARY_DEADLINE) &&
        minutes % 15 === 0
      ) {
        jobs.push({
          job: { kind: 'DAY_SUMMARY', userId: student.userId },
          id: `day-summary_${student.userId}_${local.date}_${local.time.replace(':', '')}`,
        });
      }
      for (const { job, id } of jobs) {
        try {
          await this.queues.enqueue(
            QUEUE.studentFollowUp,
            job.kind.toLowerCase().replaceAll('_', '-'),
            job,
            {
              jobId: id,
            },
          );
          queued += 1;
        } catch (err: unknown) {
          this.logger.warn(
            { event: 'meal_routine_enqueue_failed', kind: job.kind, userId: student.userId, err },
            'falha ao enfileirar a rotina alimentar; segue com os demais',
          );
        }
      }
    }
    return { status: 'SCANNED', eligible: eligible.length, queued };
  }

  async answerTimeout(
    userId: string,
    logId: string,
    now: Date = new Date(),
  ): Promise<MealRoutineResult> {
    const messages = await this.foodChat.resolveUnanswered(userId, logId, now);
    if (messages.length === 0) return { status: 'SKIPPED', reason: 'ANSWERED' };
    await this.messenger.send(userId, messages, `meal-answer_${logId}`);
    return { status: 'SENT', kind: 'MEAL_ASSUMED' };
  }

  async daySummary(userId: string, now: Date = new Date()): Promise<MealRoutineResult> {
    const { firstName, timezone } = await this.store.loadUser(userId);
    const local = localParts(now, timezone);
    if (!local) return { status: 'SKIPPED', reason: 'INVALID_TIMEZONE' };
    const today = local.date;
    const data = await this.db.runAsUser(userId, 'USER', (tx) => this.dayData(tx, userId, today));
    if (!data) return { status: 'SKIPPED', reason: 'NO_PLAN' };

    const todays = data.logs.filter((l) => l.loggedOn === today);
    if (todays.length === 0) return { status: 'SKIPPED', reason: 'NO_LOGS' };
    const planned = trackedSlots(data.structure);
    if (!dayIsClosable({ planned, logged: todays, localTime: local.time, now })) {
      return { status: 'SKIPPED', reason: 'DAY_NOT_CLOSED' };
    }

    const marker = this.keys.forUser(userId, 'day-summary', today);
    if ((await this.redis.set(marker, '1', 'EX', DAY_TTL_SECONDS, 'NX')) === null) {
      return { status: 'SKIPPED', reason: 'ALREADY_SENT' };
    }
    try {
      const totals = dayTotals(todays);
      const targets: DailyTargets = targetsForDay(data.structure, data.dayType, data.raceDay);
      const missing = missingSlots(planned, todays);
      const previous = data.logs.filter((l) => l.loggedOn !== today);
      const byDay = new Map<string, LoggedMeal[]>();
      for (const log of previous)
        byDay.set(log.loggedOn, [...(byDay.get(log.loggedOn) ?? []), log]);
      const days = [...byDay.values()].slice(-7).map(dayTotals);
      const blocks = [daySummaryBlock({ firstName, totals, waterMl: data.waterMl })];
      const note = await this.dayNote(userId, now, {
        firstName,
        dayType: data.dayType,
        strategy: data.structure.strategy,
        targets: {
          energyMinKcal: targets.energyKcal.min,
          energyMaxKcal: targets.energyKcal.max,
          proteinG: targets.proteinG,
          fiberG: targets.fiberG,
          waterMl: targets.waterMl,
        },
        consumed: totals,
        waterMl: data.waterMl,
        meals: todays.map((l) => ({
          label: MEAL_SLOT_LABELS[l.slot],
          energyKcal: Math.round(l.energyKcal),
          proteinG: Math.round(l.proteinG),
          foods: l.foods.map((food) => food.label),
        })),
        missingMeals: missing.map((s) => MEAL_SLOT_LABELS[s]),
        signals: dayReading({
          strategy: data.structure.strategy,
          targets,
          menuKcal:
            data.raceDay || data.structure.restDayNote
              ? null
              : menuKcal(data.structure.meals) || null,
          consumed: totals,
          waterMl: data.waterMl,
          meals: todays,
          complete: missing.length === 0 && todays.every((l) => l.unmatchedItems === 0),
        }),
        last7DaysAverage:
          days.length >= 2
            ? {
                days: days.length,
                energyKcal: Math.round(days.reduce((s, d) => s + d.energyKcal, 0) / days.length),
                proteinG: Math.round(days.reduce((s, d) => s + d.proteinG, 0) / days.length),
              }
            : null,
      });
      if (note) blocks.push(note);
      await this.messenger.send(userId, blocks, `day-summary_${today}`);
      return { status: 'SENT', kind: 'DAY_SUMMARY' };
    } catch (error) {
      await this.redis.del(marker);
      throw error;
    }
  }

  private async dayNote(userId: string, now: Date, input: DayReviewInput): Promise<string | null> {
    try {
      const run = await this.runner.run(dayReviewTask, input, {
        userId,
        sources: this.sources(userId, now),
        persona: await this.persona(userId, now),
      });
      return run.output.note;
    } catch (error) {
      if (!(error instanceof AgentTaskError)) throw error;
      this.logger.warn(
        { userId, taskId: error.taskId },
        'resumo do dia sem leitura do nutricionista',
      );
      return null;
    }
  }

  private async dayData(
    tx: TenantTransaction,
    userId: string,
    today: string,
  ): Promise<DayData | null> {
    const [plan] = await tx
      .select({ structure: nutritionPlans.structure, startsOn: nutritionPlans.startsOn })
      .from(nutritionPlans)
      .where(and(eq(nutritionPlans.userId, userId), eq(nutritionPlans.status, 'ACTIVE')));
    if (!plan) return null;
    const rows = await tx
      .select({
        loggedOn: foodLogs.loggedOn,
        meal: foodLogs.meal,
        items: foodLogs.items,
        totals: foodLogs.totals,
        createdAt: foodLogs.createdAt,
      })
      .from(foodLogs)
      .where(
        and(
          eq(foodLogs.userId, userId),
          eq(foodLogs.confirmed, true),
          gte(foodLogs.loggedOn, addDays(today, -(HISTORY_DAYS - 1))),
        ),
      );
    const [check] = await tx
      .select({ waterMl: dailyCheckIns.waterMl })
      .from(dailyCheckIns)
      .where(and(eq(dailyCheckIns.userId, userId), eq(dailyCheckIns.onDate, today)));
    return {
      structure: plan.structure,
      planStartsOn: plan.startsOn,
      logs: rows.map((row) => ({
        loggedOn: row.loggedOn,
        slot: row.meal as MealSlot,
        energyKcal: row.totals.energyKcal,
        proteinG: row.totals.proteinG,
        carbsG: row.totals.carbsG,
        fatG: row.totals.fatG,
        fiberG: row.totals.fiberG,
        unmatchedItems: row.totals.unmatchedItems,
        foods: row.items,
        createdAt: row.createdAt,
      })),
      dayType: (await trainingDatesOf(tx, userId, today)).has(today) ? 'TRAINING' : 'REST',
      waterMl: check?.waterMl ?? null,
      raceDay: (await loadRaceDays(tx, userId, today, today)).get(today) ?? null,
    };
  }

  private async persona(userId: string, now: Date) {
    const read = await this.state.read(userId, ['identity'], now);
    return personaOf(
      (read.slices.identity as { biologicalSex?: string | null } | undefined)?.biologicalSex,
    );
  }

  private sources(userId: string, now: Date): AgentContextSources {
    return {
      methodology: (domains) => this.methodology.render(domains),
      state: (slices) => this.state.read(userId, slices, now),
    };
  }
}
