import { Injectable, type OnModuleInit } from '@nestjs/common';
import { PinoLogger } from 'nestjs-pino';

import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { ScheduleService } from './schedule.service';

type TrainingDailyJob = { kind: 'SCAN' };
const SCAN_CRON = '* * * * *';

@Injectable()
export class TrainingDailyScheduler implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly schedule: ScheduleService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(TrainingDailyScheduler.name);
  }

  async onModuleInit(): Promise<void> {
    this.workers.create<TrainingDailyJob>(QUEUE.trainingDaily, () => this.scan());
    await this.queues
      .get(QUEUE.trainingDaily)
      .upsertJobScheduler(
        'daily-training-scan',
        { pattern: SCAN_CRON, tz: 'UTC' },
        { name: 'daily-training-scan', data: { kind: 'SCAN' } satisfies TrainingDailyJob },
      );
  }

  async scan(now = new Date()) {
    const missed = await this.schedule.markMissed(now);
    this.logger.info({ event: 'training_daily_scan', missed }, 'sessões vencidas fechadas');
    return { status: 'SCANNED', missed };
  }
}
