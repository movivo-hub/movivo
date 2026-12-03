import { Injectable } from '@nestjs/common';
import { type Job } from 'bullmq';
import { PinoLogger } from 'nestjs-pino';

export interface DeadLetterRecord {
  readonly queue: string;
  readonly jobId: string;
  readonly name: string;
  readonly attemptsMade: number;
  readonly failedReason: string;
  readonly correlationId?: string;
  readonly data: unknown;
}

export interface DeadLetterHandler {
  handle(record: DeadLetterRecord): Promise<void>;
}

export const DEAD_LETTER_HANDLER = Symbol('MOVIVO_DEAD_LETTER_HANDLER');

export function isFinalFailure(job: Pick<Job, 'attemptsMade' | 'opts'>): boolean {
  const max = job.opts.attempts ?? 1;
  return job.attemptsMade >= max;
}

export function toDeadLetterRecord(queue: string, job: Job, reason: string): DeadLetterRecord {
  const correlationId =
    typeof (job.data as { correlationId?: unknown })?.correlationId === 'string'
      ? (job.data as { correlationId: string }).correlationId
      : undefined;
  return {
    queue,
    jobId: job.id ?? 'unknown',
    name: job.name,
    attemptsMade: job.attemptsMade,
    failedReason: reason,
    correlationId,
    data: job.data,
  };
}

@Injectable()
export class LoggingDeadLetterHandler implements DeadLetterHandler {
  constructor(private readonly logger: PinoLogger) {
    this.logger.setContext(LoggingDeadLetterHandler.name);
  }

  async handle(record: DeadLetterRecord): Promise<void> {
    this.logger.error(
      {
        queue: record.queue,
        jobId: record.jobId,
        jobName: record.name,
        attemptsMade: record.attemptsMade,
        failedReason: record.failedReason,
        correlationId: record.correlationId,
      },
      'job caiu na dead-letter queue após esgotar os retries',
    );
  }
}
