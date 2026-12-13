import { Injectable, type OnModuleInit } from '@nestjs/common';

import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';
import { KnowledgeResearchService, type ResearchJob } from './knowledge-research.service';

export const RESEARCH_SCHEDULE = { pattern: '0 9 * * 1', tz: 'America/Sao_Paulo' } as const;

@Injectable()
export class KnowledgeResearchWorker implements OnModuleInit {
  constructor(
    private readonly workers: WorkerFactory,
    private readonly queues: QueueManager,
    private readonly research: KnowledgeResearchService,
  ) {}

  async onModuleInit(): Promise<void> {
    this.workers.create<ResearchJob>(QUEUE.knowledgeResearch, (job) =>
      this.research.research(job.data ?? {}),
    );
    await this.queues
      .get(QUEUE.knowledgeResearch)
      .upsertJobScheduler('knowledge-research-weekly', RESEARCH_SCHEDULE, {
        name: 'research',
        data: {} satisfies ResearchJob,
      });
  }
}
