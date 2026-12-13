import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { DomainEventHandlers, type DomainEvent } from '../domain-events/domain-event-handlers';
import type { FollowUpJob } from '../jobs/follow-up.contract';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { ConversationStore } from '../conversation/conversation-store';
import { MealTimingStore } from '../conversation/meal-timing.store';
import { reminderDecision } from '../nutrition/meal-timing';
import { FollowUpStartService } from '../student-state/follow-up-start.service';
import { localParts } from '../training/eligibility';
import { AgentMessenger } from './agent-messenger';
import { followUpScopeOf } from './follow-up-scope';
import { todayIn } from '../planning/plan-generation.service';
import { MemoryCuratorService } from './memory-curator.service';
import { CareScheduler } from './care.scheduler';
import { CareService } from './care.service';
import { CycleCareService } from './cycle-care.service';
import { MealRoutineService } from './meal-routine.service';
import { MessageQualityService } from './message-quality.service';
import { SpecialistDailyService } from './specialist-daily.service';
import { MissedSessionService } from './missed-session.service';
import { SessionSnapshotService } from './session-snapshot.service';
import { SpecialistFollowUpScheduler } from './specialist-follow-up.scheduler';
import { NutritionFollowUpService } from './nutrition-follow-up.service';
import { PainGuidanceService } from './pain-guidance.service';
import { TrainingFollowUpService } from './training-follow-up.service';
import { WorkoutFeedbackService } from './workout-feedback.service';

const SPECIALIST_DAILY_DELAY_MS = 5 * 60_000;

type StudentJob = Exclude<
  FollowUpJob,
  { kind: 'SCAN' | 'MEAL_SCAN' | 'CARE_SCAN' | 'QUALITY_REVIEW' | 'DEFERRED_MESSAGE' }
>;

@Injectable()
export class FollowUpWorker implements OnModuleInit {
  constructor(
    private readonly handlers: DomainEventHandlers,
    private readonly queues: QueueManager,
    private readonly workers: WorkerFactory,
    private readonly pain: PainGuidanceService,
    private readonly feedback: WorkoutFeedbackService,
    private readonly missed: MissedSessionService,
    private readonly curator: MemoryCuratorService,
    private readonly nutrition: NutritionFollowUpService,
    private readonly training: TrainingFollowUpService,
    private readonly specialistScan: SpecialistFollowUpScheduler,
    private readonly mealRoutine: MealRoutineService,
    private readonly specialistDaily: SpecialistDailyService,
    private readonly snapshots: SessionSnapshotService,
    private readonly care: CareService,
    private readonly careScan: CareScheduler,
    private readonly cycleCare: CycleCareService,
    private readonly quality: MessageQualityService,
    private readonly store: ConversationStore,
    private readonly messenger: AgentMessenger,
    private readonly followUpStart: FollowUpStartService,
    private readonly mealTiming: MealTimingStore,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(FollowUpWorker.name);
  }

  async onModuleInit(): Promise<void> {
    this.handlers.register({
      name: 'follow-up.session-executed',
      eventTypes: ['SessionExecuted'],
      handle: (event) => this.onSessionExecuted(event),
    });
    this.handlers.register({
      name: 'follow-up.check-in-submitted',
      eventTypes: ['CheckInSubmitted'],
      handle: (event) => this.onCheckInSubmitted(event),
    });
    this.handlers.register({
      name: 'follow-up.session-missed',
      eventTypes: ['SessionMissed'],
      handle: (event) => this.onSessionMissed(event),
    });
    this.workers.create<FollowUpJob>(QUEUE.studentFollowUp, (job) => this.process(job.data));
    await this.queues
      .get(QUEUE.studentFollowUp)
      .upsertJobScheduler(
        'specialist-follow-up-scan',
        { pattern: '* * * * *', tz: 'UTC' },
        { name: 'specialist-follow-up-scan', data: { kind: 'SCAN' } satisfies FollowUpJob },
      );
    await this.queues
      .get(QUEUE.studentFollowUp)
      .upsertJobScheduler(
        'care-scan',
        { pattern: '* * * * *', tz: 'UTC' },
        { name: 'care-scan', data: { kind: 'CARE_SCAN' } satisfies FollowUpJob },
      );
    await this.queues
      .get(QUEUE.studentFollowUp)
      .upsertJobScheduler(
        'meal-routine-scan',
        { pattern: '* * * * *', tz: 'UTC' },
        { name: 'meal-routine-scan', data: { kind: 'MEAL_SCAN' } satisfies FollowUpJob },
      );
  }

  async process(data: FollowUpJob, now: Date = new Date()) {
    switch (data.kind) {
      case 'SCAN':
        if (data.scriptId === 'meal-routine-scan') return this.mealRoutine.scan();
        if (data.scriptId === 'care-scan') {
          return this.careScan.scan(now, { force: data.force === true, userIds: data.userIds });
        }
        return this.specialistScan.scan(now, {
          force: data.force === true,
          userIds: data.userIds,
        });
      case 'MEAL_SCAN':
        return this.mealRoutine.scan();
      case 'CARE_SCAN':
        return this.careScan.scan();
      case 'QUALITY_REVIEW':
        return this.quality.review(data);
      case 'DEFERRED_MESSAGE':
        await this.messenger.send(data.userId, data.messages, data.dedupeId);
        return { status: 'SENT' };
    }
    const scope = followUpScopeOf(data);
    if (scope && !(await this.followUpStart.allows(data.userId, scope, now))) {
      return { status: 'SKIPPED', reason: 'FOLLOW_UP_NOT_STARTED' };
    }
    const result = await this.dispatch(data, now);
    const status = 'status' in result ? result.status : null;
    this.logger.info({ job: data.kind, status }, 'acompanhamento processado');
    return result;
  }

  private async dispatch(data: StudentJob, now: Date): Promise<object> {
    switch (data.kind) {
      case 'PAIN':
        return this.pain.handle(data.userId, data.executionId);
      case 'WORKOUT_FEEDBACK':
        return this.feedback.handle(data.userId, data.executionId);
      case 'SPECIALIST_DAILY':
        return this.specialistDaily.handle(data.userId, {
          source: data.source,
          replyAlways: data.replyAlways,
        });
      case 'MEAL_REMINDER':
        return this.mealReminder(data, now);
      case 'DAY_SUMMARY':
        return this.mealRoutine.daySummary(data.userId);
      case 'LOGGING_GAP':
        return this.mealRoutine.loggingGap(data.userId);
      case 'MISSED_SESSION':
        return this.missed.handle(data.userId);
      case 'NUTRITION_FOLLOW_UP':
        return this.nutrition.handle(data.userId);
      case 'TRAINING_FOLLOW_UP':
        return this.training.handle(data.userId);
      case 'CARE':
        return data.task === 'DAILY'
          ? this.dailyCare(data.userId)
          : data.task === 'NIGHTLY'
            ? this.care.nightly(data.userId)
            : this.care.closeDigest(data.userId);
      case 'MEMORY_CURATE':
        return this.curator.handle(data.userId);
    }
  }

  private async mealReminder(
    data: Extract<FollowUpJob, { kind: 'MEAL_REMINDER' }>,
    now: Date,
  ): Promise<{ status: string }> {
    if (!data.postponed) {
      const { timezone } = await this.store.loadUser(data.userId);
      const local = localParts(now, timezone);
      const decision = local
        ? reminderDecision(
            data.slot,
            local.time,
            await this.mealTiming.delaysOn(data.userId, local.date),
          )
        : { verdict: 'SEND' as const };
      if (decision.verdict === 'SKIP') return { status: 'SKIPPED' };
      if (decision.verdict === 'LATER') {
        const job: FollowUpJob = { ...data, postponed: true };
        await this.queues.enqueue(QUEUE.studentFollowUp, 'meal-reminder', job, {
          jobId: `meal-reminder_${data.userId}_${local?.date}_${data.slot}_later`,
          delay: decision.delayMs,
        });
        return { status: 'POSTPONED' };
      }
    }
    return this.mealRoutine.reminder(data.userId, data.slot);
  }

  private async dailyCare(userId: string) {
    let cycle: Awaited<ReturnType<CycleCareService['run']>> | { status: 'FAILED' };
    try {
      cycle = await this.cycleCare.run(userId);
    } catch (err: unknown) {
      this.logger.warn({ userId, err, event: 'cycle_care_failed' }, 'cuidado do ciclo falhou');
      cycle = { status: 'FAILED' };
    }
    return { cycle, care: await this.care.daily(userId) };
  }

  private async onSessionExecuted(event: DomainEvent): Promise<void> {
    const { executionId, painCount, status } = event.payload;
    if (!event.userId || typeof executionId !== 'string') return;
    if (status === 'COMPLETED' || status === 'PARTIAL') {
      await this.snapshots.capture(event.userId, executionId).catch((err: unknown) => {
        this.logger.warn({ err, executionId, event: 'session_snapshot_failed' }, 'snapshot falhou');
      });
    }
    if (Number(painCount) > 0) {
      const job: FollowUpJob = { kind: 'PAIN', userId: event.userId, executionId };
      await this.queues.enqueue(QUEUE.studentFollowUp, 'pain-guidance', job, {
        jobId: `pain-guidance_${executionId}`,
      });
      return;
    }
    if (status !== 'COMPLETED' && status !== 'PARTIAL') return;
    const job: FollowUpJob = { kind: 'WORKOUT_FEEDBACK', userId: event.userId, executionId };
    await this.queues.enqueue(QUEUE.studentFollowUp, 'workout-feedback', job, {
      jobId: `workout-feedback_${executionId}`,
    });
    await this.enqueueDailyRead(event.userId);
  }

  private async onCheckInSubmitted(event: DomainEvent): Promise<void> {
    if (!event.userId || event.payload.scope !== 'DAILY') return;
    await this.enqueueDailyRead(event.userId);
  }

  private async enqueueDailyRead(userId: string): Promise<void> {
    const { timezone } = await this.store.loadUser(userId);
    const job: FollowUpJob = { kind: 'SPECIALIST_DAILY', userId, source: 'CHECK_IN' };
    await this.queues.enqueue(QUEUE.studentFollowUp, 'specialist-daily', job, {
      jobId: `specialist-daily_${userId}_${todayIn(timezone, new Date())}`,
      delay: SPECIALIST_DAILY_DELAY_MS,
    });
  }

  private async onSessionMissed(event: DomainEvent): Promise<void> {
    if (!event.userId) return;
    const { timezone } = await this.store.loadUser(event.userId);
    const job: FollowUpJob = { kind: 'MISSED_SESSION', userId: event.userId };
    await this.queues.enqueue(QUEUE.studentFollowUp, 'missed-session', job, {
      jobId: `missed-session_${event.userId}_${todayIn(timezone, new Date())}`,
    });
  }
}
