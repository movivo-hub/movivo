import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, asc, eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { planSessions, scheduledSessions } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { ContactPreferenceService } from '../student-state/contact-preference.service';
import { FollowUpStartService } from '../student-state/follow-up-start.service';
import { firstNameOf, loadEligibleStudents, localParts, type ScanOptions } from './eligibility';
import { ScheduleService } from './schedule.service';
import { TrainingLinkService } from './training-link.service';
import { WorkoutLogService } from './workout-log.service';

type TrainingDailyJob = { kind: 'SCAN'; force?: boolean; userIds?: string[] };
const SCAN_CRON = '* * * * *';
const SEND_TIME = '04:00';
const MARKER_TTL_SECONDS = 48 * 3_600;

@Injectable()
export class TrainingDailyScheduler implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly db: TenantDatabase,
    private readonly links: TrainingLinkService,
    private readonly schedule: ScheduleService,
    private readonly workouts: WorkoutLogService,
    private readonly followUp: FollowUpStartService,
    private readonly contact: ContactPreferenceService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TrainingDailyScheduler.name);
  }

  async onModuleInit(): Promise<void> {
    this.workers.create<TrainingDailyJob>(QUEUE.trainingDaily, (job) =>
      this.scan(new Date(), { force: job.data.force === true, userIds: job.data.userIds }),
    );
    await this.queues
      .get(QUEUE.trainingDaily)
      .upsertJobScheduler(
        'daily-training-scan',
        { pattern: SCAN_CRON, tz: 'UTC' },
        { name: 'daily-training-scan', data: { kind: 'SCAN' } satisfies TrainingDailyJob },
      );
  }

  async scan(now = new Date(), options: ScanOptions = {}) {
    const everyone = !options.userIds?.length;
    const closed = everyone ? await this.closeForgotten(now) : 0;
    const missed = everyone ? await this.schedule.markMissed(now) : 0;
    const eligible = await loadEligibleStudents(this.db, options.userIds);
    let sent = 0;
    let failed = 0;
    for (const student of eligible) {
      const local = localParts(now, student.timezone);
      if (!local || (!options.force && local.time !== SEND_TIME)) continue;
      try {
        if (!(await this.followUp.allows(student.userId, 'TRAINING_DAY', now))) continue;
        if (await this.sendDay(student, local.date, local.time)) sent += 1;
      } catch (err: unknown) {
        failed += 1;
        this.logger.warn(
          { event: 'training_daily_failed', userId: student.userId, err },
          'falha ao enviar o link do dia; segue com os demais',
        );
      }
    }
    this.logger.info(
      { event: 'training_daily_scan', eligible: eligible.length, sent, failed, missed, closed },
      'varredura do link diário concluída',
    );
    if (failed > 0) throw new Error(`${failed} aluno(s) sem o link do dia nesta varredura`);
    return { status: 'SCANNED', eligible: eligible.length, sent, missed };
  }

  private async closeForgotten(now: Date): Promise<number> {
    try {
      return await this.workouts.closeForgotten(now);
    } catch (err: unknown) {
      this.logger.warn(
        { event: 'forgotten_workouts_failed', err },
        'treinos abertos não encerrados nesta varredura',
      );
      return 0;
    }
  }

  private async sendDay(
    student: { userId: string; name: string | null },
    date: string,
    localTime: string,
  ): Promise<boolean> {
    const marker = this.keys.forUser(student.userId, 'training-daily', 'decided', date);
    if ((await this.redis.exists(marker)) === 1) return false;
    const titles = await this.db.runAsUser(student.userId, 'USER', async (tx) => {
      const rows = await tx
        .select({ title: planSessions.title, status: scheduledSessions.status })
        .from(scheduledSessions)
        .innerJoin(planSessions, eq(planSessions.id, scheduledSessions.planSessionId))
        .where(
          and(
            eq(scheduledSessions.userId, student.userId),
            eq(scheduledSessions.scheduledOn, date),
          ),
        )
        .orderBy(asc(scheduledSessions.createdAt));
      if (rows.some((r) => r.status === 'DONE' || r.status === 'PARTIAL')) return null;
      return rows.filter((r) => r.status === 'PLANNED').map((r) => r.title);
    });
    if (titles === null) return false;
    const { nutrition, fewerMessages } = await this.contact.of(student.userId);
    if (titles.length === 0 && fewerMessages) return false;
    await this.links.sendDaily({
      userId: student.userId,
      firstName: firstNameOf(student.name),
      titles,
      date,
      localTime,
      nutrition,
    });
    await this.redis.set(marker, '1', 'EX', MARKER_TTL_SECONDS);
    return true;
  }
}
