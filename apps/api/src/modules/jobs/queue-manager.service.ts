import { Injectable, type OnModuleInit } from '@nestjs/common';
import { type ConnectionOptions, type JobsOptions, Queue } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

import { AppConfigService } from '../../core/config';
import {
  buildBullConnection,
  bullPrefix,
  QUEUE,
  QUEUE_REGISTRY,
  type QueueName,
  resolveJobOptions,
} from './jobs.config';

@Injectable()
export class QueueManager implements OnModuleInit {
  private readonly queues = new Map<QueueName, Queue>();

  constructor(
    private readonly config: AppConfigService,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(QueueManager.name);
  }

  onModuleInit(): void {
    const connection = buildBullConnection(this.config) as ConnectionOptions;
    const prefix = bullPrefix(this.config);
    for (const name of Object.keys(QUEUE_REGISTRY) as QueueName[]) {
      this.queues.set(name, new Queue(name, { connection, prefix }));
    }
    this.logger.info({ queues: [...this.queues.keys()] }, 'filas BullMQ registradas');
  }

  get(name: QueueName): Queue {
    const queue = this.queues.get(name);
    if (!queue) throw new Error(`fila não registrada: ${name}`);
    return queue;
  }

  async enqueue(
    name: QueueName,
    jobName: string,
    data: unknown,
    overrides: JobsOptions = {},
  ): Promise<string> {
    const job = await this.get(name).add(jobName, data, {
      ...resolveJobOptions(name),
      ...overrides,
    });
    return job.id ?? 'unknown';
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.queues.values()].map((q) => q.close()));
    this.queues.clear();
  }

  registeredNames(): QueueName[] {
    return [...this.queues.keys()];
  }

  deadLetterQueue(): Queue {
    return this.get(QUEUE.deadLetter);
  }
}
