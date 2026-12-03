import { Module, type OnApplicationShutdown } from '@nestjs/common';

import { DEAD_LETTER_HANDLER, LoggingDeadLetterHandler } from './dlq.handler';
import { PlanDocumentRegistry } from './plan-document.registry';
import { QueueManager } from './queue-manager.service';
import { SanityWorker } from './sanity.worker';
import { WorkerFactory } from './worker.factory';

@Module({
  providers: [
    QueueManager,
    WorkerFactory,
    SanityWorker,
    PlanDocumentRegistry,
    { provide: DEAD_LETTER_HANDLER, useClass: LoggingDeadLetterHandler },
  ],
  exports: [QueueManager, WorkerFactory, PlanDocumentRegistry],
})
export class JobsModule implements OnApplicationShutdown {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
  ) {}

  async onApplicationShutdown(): Promise<void> {
    await this.workers.closeAll();
    await this.queues.closeAll();
  }
}
