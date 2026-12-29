import { Inject, Injectable, type OnModuleInit } from '@nestjs/common';
import { Redis } from 'ioredis';
import { PinoLogger } from 'nestjs-pino';

import { TenantDatabase } from '../../core/database/tenant-database.service';
import { REDIS_CLIENT, REDIS_KEY_BUILDER, type RedisKeyBuilder } from '../../core/redis';
import { DomainEventHandlers } from '../domain-events/domain-event-handlers';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { loadEligibleStudents, localParts, type ScanOptions } from '../training/eligibility';
import { CycleRenewalService } from './cycle-renewal.service';
import { ReassessmentService, type ReassessmentJob } from './reassessment.service';

const RUN_TIME = '16:00';
const MARKER_TTL_SECONDS = 48 * 3_600;

@Injectable()
export class ReassessmentWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly handlers: DomainEventHandlers,
    private readonly db: TenantDatabase,
    private readonly reassessments: ReassessmentService,
    private readonly renewal: CycleRenewalService,
    @Inject(REDIS_CLIENT) private readonly redis: Redis,
    @Inject(REDIS_KEY_BUILDER) private readonly keys: RedisKeyBuilder,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(ReassessmentWorker.name);
  }

  async onModuleInit(): Promise<void> {
    this.handlers.register({
      name: 'reassessment.retry-on-case-resolved',
      eventTypes: ['ExceptionResolved'],
      handle: async ({ id, userId, payload }) => {
        if (!userId || payload.kind !== 'DECISION_FAILURE' || payload.outcome !== 'RESOLVED') {
          return;
        }
        await this.reassessments.retryFromCase(userId, String(payload.exceptionCaseId), id);
      },
    });
    this.workers.create<ReassessmentJob & { force?: boolean; userIds?: string[] }>(
      QUEUE.cycleReassessment,
      (job) =>
        job.data.kind === 'RENEW' && job.data.userId && job.data.reassessmentId
          ? this.renewal.handle(job.data.userId, job.data.reassessmentId)
          : this.scan(new Date(), { force: job.data.force === true, userIds: job.data.userIds }),
    );
    await this.queues
      .get(QUEUE.cycleReassessment)
      .upsertJobScheduler(
        'cycle-reassessment-scan',
        { pattern: '* * * * *', tz: 'UTC' },
        { name: 'cycle-reassessment-scan', data: { kind: 'SCAN' } satisfies ReassessmentJob },
      );
  }

  async scan(now = new Date(), options: ScanOptions = {}) {
    const eligible = await loadEligibleStudents(this.db, options.userIds);
    let opened = 0;
    let renewed = 0;
    for (const student of eligible) {
      const local = localParts(now, student.timezone);
      if (!local || (!options.force && local.time !== RUN_TIME)) continue;
      const marker = this.keys.forUser(student.userId, 'cycle-reassessment', 'day', local.date);
      if (!options.force && (await this.redis.exists(marker)) === 1) continue;
      try {
        const { userId, timezone } = student;
        const result = await this.reassessments.openDue(userId, timezone, now);
        if (result.status === 'OPENED') opened += 1;
        else if (await this.reassessments.renewUnanswered(userId, timezone, now)) renewed += 1;
        await this.redis.set(marker, '1', 'EX', MARKER_TTL_SECONDS);
      } catch (err: unknown) {
        this.logger.warn(
          { event: 'cycle_reassessment_failed', userId: student.userId, err },
          'falha ao abrir a reavaliação; segue com os demais',
        );
      }
    }
    const stuck = await this.reassessments.stuckRenewals(now);
    for (const { id, userId, attempt, expired } of stuck) {
      if (expired) await this.renewal.fail(userId, id, 'três dias de tentativas sem concluir');
      else await this.reassessments.enqueueRenewal(userId, id, attempt);
    }
    return {
      status: 'SCANNED',
      eligible: eligible.length,
      opened,
      renewed,
      resumed: stuck.length,
    };
  }
}
