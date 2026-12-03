import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { studentRaces, users } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { DomainEventHandlers } from '../domain-events/domain-event-handlers';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { loadEligibleStudents, localParts } from '../training/eligibility';
import { RaceFuelingService } from './race-fueling.service';
import { RaceService, type FuelingJob } from './race.service';

type ScanJob = { kind: 'SCAN' };
const DAILY_HOUR = 5;
const MARKER_TTL_SECONDS = 48 * 3_600;

@Injectable()
export class RaceScheduler implements OnModuleInit {
  constructor(
    private readonly handlers: DomainEventHandlers,
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly db: TenantDatabase,
    private readonly races: RaceService,
    private readonly fueling: RaceFuelingService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(RaceScheduler.name);
  }

  async onModuleInit(): Promise<void> {
    this.handlers.register({
      name: 'races.fueling-on-decision',
      eventTypes: ['DecisionMade'],
      handle: async (event) => {
        if (event.payload.verdict !== 'EXECUTE') return;
        await this.fueling.onDecision(String(event.payload.decisionId));
      },
    });
    this.handlers.register({
      name: 'races.fueling-on-case-rejected',
      eventTypes: ['ExceptionResolved'],
      handle: async (event) => {
        if (event.payload.outcome !== 'REJECTED') return;
        if (typeof event.payload.exceptionCaseId !== 'string') return;
        await this.fueling.onRejected(event.payload.exceptionCaseId);
      },
    });
    this.handlers.register({
      name: 'races.trial-on-session-executed',
      eventTypes: ['SessionExecuted'],
      handle: async (event) => {
        if (!event.userId || typeof event.payload.executionId !== 'string') return;
        await this.fueling.onSessionExecuted(event.userId, event.payload.executionId);
        await this.races.onCalibrationExecuted(event.userId, event.payload.executionId);
      },
    });
    this.handlers.register({
      name: 'races.sync-on-onboarding',
      eventTypes: ['OnboardingCompleted'],
      handle: async (event) => {
        if (event.userId) await this.races.syncFromGoal(event.userId, new Date(), { notify: true });
      },
    });
    this.workers.create<FuelingJob | ScanJob>(QUEUE.raceFueling, (job) =>
      job.name === 'generate'
        ? this.fueling.generate(job.data as FuelingJob)
        : this.scan(new Date()),
    );
    await this.queues
      .get(QUEUE.raceFueling)
      .upsertJobScheduler(
        'race-scan',
        { pattern: '*/15 * * * *', tz: 'UTC' },
        { name: 'race-scan', data: { kind: 'SCAN' } satisfies ScanJob },
      );
  }

  async scan(now: Date): Promise<{ students: number; failed: number }> {
    const students = await this.studentsToScan();
    let failed = 0;
    for (const student of students) {
      const local = localParts(now, student.timezone);
      if (!local) continue;
      const hour = Number(local.time.slice(0, 2));
      try {
        if (student.hasRace) {
          await this.fueling.remind(student.userId, { date: local.date, hour });
          await this.races.calibrate(student.userId, { date: local.date, hour });
        }
        if (hour < DAILY_HOUR) continue;
        const marker = this.keys.forUser(student.userId, 'races', 'day', local.date);
        if ((await this.redis.set(marker, '1', 'EX', MARKER_TTL_SECONDS, 'NX')) === null) continue;
        if (!student.hasRace) {
          await this.races.syncFromGoal(student.userId, now);
          continue;
        }
        await this.fueling.scheduleTrials(student.userId, local.date);
        await this.fueling.ensureFinal(student.userId, local.date);
        if (new Date(`${local.date}T00:00:00Z`).getUTCDay() === 1) {
          await this.races.reassess(student.userId, now);
        }
      } catch (err: unknown) {
        failed += 1;
        this.logger.warn(
          { event: 'race_scan_failed', userId: student.userId, err },
          'falha na varredura de provas; segue com os demais',
        );
      }
    }
    if (failed > 0) throw new Error(`${failed} aluno(s) com falha na varredura de provas`);
    return { students: students.length, failed };
  }

  private async studentsToScan() {
    const withRace = await this.db.runAsSystem((tx) =>
      tx
        .selectDistinct({ userId: studentRaces.userId, timezone: users.timezone })
        .from(studentRaces)
        .innerJoin(users, eq(users.id, studentRaces.userId))
        .where(and(eq(studentRaces.status, 'ACTIVE'), eq(studentRaces.priority, 'A'))),
    );
    const known = new Set(withRace.map((s) => s.userId));
    const eligible = await loadEligibleStudents(this.db);
    return [
      ...withRace.map((s) => ({ ...s, hasRace: true })),
      ...eligible
        .filter((s) => !known.has(s.userId))
        .map((s) => ({ userId: s.userId, timezone: s.timezone, hasRace: false })),
    ];
  }
}
