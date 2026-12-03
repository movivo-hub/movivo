import { Injectable, type OnModuleInit } from '@nestjs/common';
import { inArray, sql } from 'drizzle-orm';
import { PinoLogger } from 'nestjs-pino';

import { domainEvents } from '../../core/database/schema';
import { TenantDatabase } from '../../core/database/tenant-database.service';
import { QUEUE } from '../jobs/jobs.config';
import { QueueManager } from '../jobs/queue-manager.service';
import { WorkerFactory } from '../jobs/worker.factory';

export interface DomainEventJob {
  eventId: string;
}

type RelayJob = { kind: 'SCAN' | 'KICK' };

const RELAY_BATCH = 200;
const RELAY_SCAN_EVERY_MS = 10_000;

@Injectable()
export class OutboxRelay implements OnModuleInit {
  constructor(
    private readonly db: TenantDatabase,
    private readonly queues: QueueManager,
    private readonly workers: WorkerFactory,
    private readonly logger: PinoLogger,
  ) {
    this.logger.setContext(OutboxRelay.name);
  }

  async onModuleInit(): Promise<void> {
    this.workers.create<RelayJob>(QUEUE.outboxRelay, async () => ({
      published: await this.relay(),
    }));
    await this.queues
      .get(QUEUE.outboxRelay)
      .upsertJobScheduler(
        'outbox-relay-scan',
        { every: RELAY_SCAN_EVERY_MS },
        { name: 'outbox-relay-scan', data: { kind: 'SCAN' } satisfies RelayJob },
      );
  }

  async flushSoon(): Promise<void> {
    await this.queues.enqueue(
      QUEUE.outboxRelay,
      'outbox-relay-kick',
      { kind: 'KICK' },
      {
        deduplication: { id: 'outbox-relay-kick' },
      },
    );
  }

  async relay(): Promise<number> {
    return this.db.runAsSystem(async (tx) => {
      const pending = await tx.execute<{ id: string; type: string }>(
        sql`select id, type from ${domainEvents}
            where ${domainEvents.publishedAt} is null
            order by ${domainEvents.occurredAt}
            limit ${RELAY_BATCH}
            for update skip locked`,
      );
      if (pending.length === 0) return 0;
      for (const event of pending) {
        await this.queues.enqueue(
          QUEUE.domainEvents,
          event.type,
          { eventId: event.id } satisfies DomainEventJob,
          { jobId: event.id },
        );
      }
      await tx
        .update(domainEvents)
        .set({ publishedAt: new Date(), attempts: sql`${domainEvents.attempts} + 1` })
        .where(
          inArray(
            domainEvents.id,
            pending.map((event) => event.id),
          ),
        );
      this.logger.debug({ published: pending.length }, 'eventos de domínio publicados');
      return pending.length;
    });
  }
}
