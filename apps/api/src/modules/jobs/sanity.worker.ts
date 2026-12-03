import { Injectable, type OnModuleInit } from '@nestjs/common';

import { QUEUE } from './jobs.config';
import { WorkerFactory } from './worker.factory';

interface SanityJob {
  echo?: string;
  fail?: boolean;
  correlationId?: string;
}

@Injectable()
export class SanityWorker implements OnModuleInit {
  constructor(private readonly workers: WorkerFactory) {}

  onModuleInit(): void {
    this.workers.create<SanityJob>(QUEUE.sanity, async (job) => {
      if (job.data.fail) throw new Error('sanity job configurado para falhar');
      return { echo: job.data.echo ?? '' };
    });
  }
}
